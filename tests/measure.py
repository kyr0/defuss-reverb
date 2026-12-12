"""Measure a wet stereo impulse for every factory program at 48 kHz. Requires numpy, scipy and a C++17 compiler.

With --calibrate it also rescales presets/calibration-v1.json so each program's 1 kHz T30 meets its target; run
scripts/tables.py and measure again afterwards (`make calibrate` repeats this until the scales settle)."""
import ctypes as C
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal

root=Path(__file__).resolve().parents[1]
build=root/'build';build.mkdir(exist_ok=True);lib=build/'libmeasure.so'
subprocess.run(['c++','-std=c++17','-O3','-ffp-contract=off','-shared','-fPIC',str(root/'src/dsp/engine.cpp'),'-o',str(lib)],check=True)
d=C.CDLL(str(lib));d.dap_init.argtypes=[C.c_float,C.c_uint,C.c_float];d.dap_set.argtypes=[C.c_uint,C.c_float]
for name in ['dap_input','dap_output']:getattr(d,name).restype=C.POINTER(C.c_float)
sr=48000;assert d.dap_init(sr,1,0)==0
view=lambda p:np.ctypeslib.as_array(p,shape=(256,))
x=view(d.dap_input(0));outs=[view(d.dap_output(i)) for i in range(2)]
bank=json.loads((root/'presets/factory-v1.json').read_text())['presets']
P={f['name']:i for i,f in enumerate(json.loads((root/'src/registry.json').read_text())['fields'])}
def measure(y,freq):
    filtered=signal.sosfilt(signal.butter(4,[freq/2**.5,freq*2**.5],btype='bandpass',fs=sr,output='sos'),y,axis=1)
    energy=np.cumsum(np.sum(filtered**2,axis=0)[::-1])[::-1]
    db=10*np.log10(np.maximum(energy/max(1e-20,energy[0]),1e-100));idx=np.flatnonzero((db<=-5)&(db>=-35))[::16]
    if len(idx)<10:return None
    t=idx/sr;m,b=np.polyfit(t,db[idx],1)
    return {'seconds':round(-60/m,4),'r2':round(1-np.sum((db[idx]-t*m-b)**2)/np.sum((db[idx]-np.mean(db[idx]))**2),5)}
rows=[]
for i,p in enumerate(bank):
    target=p['parameters']['rt60S'];n=round(sr*(1.9*target+1));y=np.empty((2,n),np.float32)
    # Gain compensation off: it would scale the tail by a gain learned from the impulse.
    d.dap_set(P['preset'],i);d.dap_set(P['wet'],1);d.dap_set(P['gainMatch'],0);d.dap_reset()
    for off in range(0,n,256):
        block=min(256,n-off);x.fill(0)
        if off==0:x[0]=.5
        d.dap_process(0,block)
        for c,out in enumerate(outs):y[c,off:off+block]=out[:block]
    assert np.isfinite(y).all()
    rows.append({'id':p['id'],'mode':p['mode'],'targetSeconds':target,'peak':round(float(np.max(np.abs(y))),5),
                 'octaves':{str(f):measure(y,f) for f in [125,1000,8000]}})
(root/'docs/decay-measurements.json').write_text(json.dumps({'rate':sr,'method':'stereo octave-band Schroeder T30 (-5 to -35 dB), seconds; 0.5 impulse; freeze off; 100% wet','programs':rows},indent=2)+'\n')
print(sorted([(round(abs(r['octaves']['1000']['seconds']/r['targetSeconds']-1),3),r['id']) for r in rows if r['mode']!='nonlinear-gated'],reverse=True)[:12])
if '--calibrate' in sys.argv:
    # The gated mode's envelope, not its network, sets its length, so its scales stay as they are.
    path=root/'presets/calibration-v1.json';scales=json.loads(path.read_text())
    for r in rows:
        if r['mode']!='nonlinear-gated':scales[r['id']]=round(scales[r['id']]*r['targetSeconds']/r['octaves']['1000']['seconds'],6)
    path.write_text(json.dumps(scales,indent=2)+'\n')
