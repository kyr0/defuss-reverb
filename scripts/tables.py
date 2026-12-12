"""One authoritative bank and param order for the C++ ABI and TypeScript."""
import hashlib
import json
import math
from pathlib import Path

root=Path(__file__).resolve().parents[1]
# VERIFIED: hoisted CloudSeedCore files stay byte-identical to their git blobs at the pinned upstream commit
# deb21ded9eb7dad9b3ff94ce1ba96a963716594e (DSP/LcgRandom.h, LICENSE).
for name,expected in {'src/dsp/cloudseed/LcgRandom.h':'f19d68a690d17cf4d0490a4982984d91172b9dfe',
                      'licenses/CloudSeedCore.txt':'0c1e1d42551e22903b7d545be97f141cd7516b09'}.items():
 data=(root/name).read_bytes()
 if hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()!=expected:
  raise ValueError('CloudSeed blob mismatch: '+name)
# VERIFIED: Gain compensation's copies of defuss-audio-processors stay byte-identical to their git blobs at the pinned
# upstream commit 5a1d6438f2bb5b2fcea8af1ad2209af23b6d039c (c/dap.h, c/lib/k_weighting.h, c/utilities/loudness_match.h).
for name,expected in {'src/dsp/dap/dap.h':'3d50cb74582f1a756356d0914be8d7597dd27cc1',
                      'src/dsp/dap/lib/k_weighting.h':'e38d9962f5996ed9a130085cd1308100e98af6ed',
                      'src/dsp/dap/utilities/loudness_match.h':'a549780539941e220617275db1207c123c25de82'}.items():
 data=(root/name).read_bytes()
 if hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()!=expected:
  raise ValueError('defuss-audio-processors blob mismatch: '+name)
bank=json.loads((root/'presets/factory-v1.json').read_text());reg=json.loads((root/'src/registry.json').read_text())
scales=json.loads((root/'presets/calibration-v1.json').read_text())
order=['classic-plate','smooth-plate','vintage-plate','concert-hall','random-hall','chamber','room','trance-space','infinite-space','nonlinear-gated','velvet-hall','shimmer-hall']
fields=reg['fields']; presets=[];values=[]
for i,p in enumerate(bank['presets']):
 d={**reg['defaults'],**p['parameters'],'preset':i,'mode':order.index(p['mode']),'wet':p['insertMix']}
 d.update(p.get('editor', {}))
 row={f['name']:d[f['member']] for f in fields}
 for f in fields:
  x=row[f['name']];assert math.isfinite(x) and f['min']<=x<=f['max'],(p['id'],f['name'],x)
 assert p['genre'] in bank['genres'],(p['id'],p['genre'])
 presets.append({k:p[k] for k in ('id','name','mode','genre','source','use','sendDb','insertMix')} | {'params':row})
 values.append([d[f['member']] for f in fields])
initial=next(i for i,p in enumerate(presets) if p['id']==reg['initial'])
def fl(v):return repr(float(v))+'f'
members=[f['member'] for f in fields]
enum=['P_'+f['name'] for f in fields]
hpp=['#pragma once','enum ParamId { '+', '.join(enum)+', P_COUNT };','struct Preset {']
hpp.extend('    float '+f+';' for f in members);hpp+=['};','inline constexpr int initialPreset = '+str(initial)+';']
for name,vs in [('paramMin',[x['min'] for x in fields]),('paramMax',[x['max'] for x in fields]),('timeScale',[scales[p['id']] for p in presets])]:
 hpp+=['inline constexpr float '+name+'[] = {'+', '.join(map(fl,vs))+'};']
hpp+=['inline constexpr Preset factory[] = {']+['  {'+', '.join(map(fl,v))+'},' for v in values]+['};','inline void writeParam(Preset &p,int id,float v) { switch(id) {']
hpp+=['case '+e+': p.'+m+'=v; break;' for e,m in zip(enum,members)]+['} }']
hpp+=['inline float readParam(const Preset &p,int id) { switch(id) {']+['case '+e+': return p.'+m+';' for e,m in zip(enum,members)]+['default: return 0; } }']
(root/'src/dsp/bank.hpp').write_text('\n'.join(hpp)+'\n')
specs=[dict(name=f['name'],default=values[initial][i],min=f['min'],max=f['max'],**({'unit':f['unit']} if f['unit'] else {})) for i,f in enumerate(fields)]
specs[0]['values']=[p['name'] for p in presets];specs[1]['values']=[next(m['name'] for m in bank['modes'] if m['id']==k) for k in order]
make=lambda x:json.dumps(x,ensure_ascii=False,separators=(',',':'))
(root/'src/bank.ts').write_text('// Generated from factory-v1.json and registry.json by scripts/tables.py.\nexport const specs = '+make(specs)+' as const;\nexport type Parameter = typeof specs[number]["name"];\nexport type Values = Record<Parameter,number>;\nexport interface FactoryProgram { id:string; name:string; mode:string; genre:string; source:string; use:string; sendDb:number; insertMix:number; params:Values }\n/** Genre groups in display order; every program names one. */\nexport const genres: readonly string[] = '+json.dumps(bank['genres'])+';\nexport const presets: FactoryProgram[] = '+make(presets)+';\nexport const modes = '+make(order)+' as const;\nexport const initialPreset = '+str(initial)+';\nexport const labels:Record<Parameter,string> = '+make({f['name']:f['label'] for f in fields})+';\n')
