"""Create an isolated environment with bundled pip. Does not fetch packages."""
import shutil
import subprocess
import sys
import sysconfig
import venv
from pathlib import Path

root = Path(__file__).resolve().parent
env = root / '.venv'
venv.EnvBuilder(with_pip=False).create(env)
binary = env / ('Scripts' if (env/'Scripts/python.exe').exists() else 'bin')
python = binary / ('python.exe' if sys.platform=='win32' else 'python')
if sysconfig.get_platform().startswith('mingw') or (binary.name=='bin' and python.suffix=='.exe'):
    base = Path(sys.base_prefix)/'bin'
    version = f'{sys.version_info.major}.{sys.version_info.minor}'
    for name in (f'libpython{version}.dll','libgcc_s_seh-1.dll','libwinpthread-1.dll'):
        if (base/name).exists() and not (binary/name).exists():
            shutil.copy2(base/name,binary/name)
    site = env/'lib'/f'python{version}'/'site-packages'
    site.mkdir(parents=True,exist_ok=True)
    (site/'msys-runtime.pth').write_text('import os,sys; os._wearly_runtime = os.add_dll_directory(os.path.join(sys.base_prefix,"bin"))\n',encoding='ascii')
subprocess.run([python,'-m','ensurepip','--default-pip'],check=True)
subprocess.run([python,'-c','import ssl,sqlite3,sys;assert sys.prefix != sys.base_prefix;print(sys.executable)'],check=True)
if not (root/'.env').exists():
    shutil.copyfile(root/'.env.example',root/'.env')
