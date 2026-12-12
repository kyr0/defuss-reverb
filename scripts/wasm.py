"""Rebuild both zero-import DAP reactors with Zig 0.14.1 (ZIG may specify an executable)."""
import os
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parents[1]
def uleb(n):
    out=bytearray()
    while n>=128: out.append(128+(n&127));n>>=7
    return bytes(out)+bytes([n])
def read(b,p):
    n=s=0
    while True:
        v=b[p];p+=1;n|=(v&127)<<s
        if v<128:return n,p
        s+=7
def name(b,p):
    size,p=read(b,p);return b[p:p+size].decode(),p+size
def standalone(blob):
    # WASI libc links unused diagnostic streams. Replace only those imported
    # functions with local WASI errno=BADF returns, retaining all function IDs.
    head=blob[:8];p=8;sections=[];types=[]
    while p<len(blob):
        sid=blob[p];size,pos=read(blob,p+1);b=blob[pos:pos+size];p=pos+size
        if sid==2:
            count,k=read(b,0)
            for _ in range(count):
                module,k=name(b,k);symbol,k=name(b,k)
                if module!='wasi_snapshot_preview1' or symbol not in ('fd_close','fd_seek','fd_write') or b[k]!=0:
                    raise RuntimeError(f'unexpected dependency {module}.{symbol}')
                t,k=read(b,k+1);types.append(t)
            assert k==len(b)
            continue
        if types and sid in (3,10):
            count,k=read(b,0)
            prefix=b''.join(uleb(t) for t in types) if sid==3 else bytes([4,0,65,8,11])*len(types)
            b=uleb(count+len(types))+prefix+b[k:]
        sections.append(bytes([sid])+uleb(len(b))+b)
    return head+b''.join(sections)
zig=os.getenv('ZIG') or 'zig'
# VERIFIED: the checked-in reactors and their hashes in docs/verification.md come from this exact compiler; `make wasm`
# with it reproduces them byte for byte.
version=subprocess.run([zig,'version'],check=True,capture_output=True,text=True).stdout.strip()
if version!='0.14.1':
    raise SystemExit(f'{zig} is Zig {version}; the WASM build needs Zig 0.14.1 (set ZIG, or `mise install`)')
build=root/'build';build.mkdir(exist_ok=True)
exports=['dap_init', 'dap_block', 'dap_param_count', 'dap_input_channels', 'dap_output_channels', 'dap_input', 'dap_output', 'dap_wet', 'dap_get', 'dap_applied_wet', 'dap_set', 'dap_reset', 'dap_process', 'dap_sidechain', 'dap_simd']
subprocess.run(['python3',root/'scripts/tables.py'],check=True)
for variant,flags in [('simd',['-msimd128']),('scalar',['-mno-simd128'])]:
    tmp=build/(variant+'.wasi')
    cmd=[zig,'c++','-target','wasm32-wasi','-mexec-model=reactor','-std=c++17','-O3','-ffp-contract=off','-fno-exceptions','-fno-rtti',*flags,root/'src/dsp/engine.cpp',*['-Wl,--export='+x for x in exports],'-Wl,-z,stack-size=262144','-Wl,--strip-all','-o',tmp]
    subprocess.run(cmd,check=True)
    (root/'wasm'/('reverb-'+variant+'.wasm')).write_bytes(standalone(tmp.read_bytes()))
