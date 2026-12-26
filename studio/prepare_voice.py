"""Build an offline Studio-only inference environment from installed files."""
from importlib import metadata
from pathlib import Path
import json
import csv
import hashlib
import base64
import os
import shutil
import subprocess
import sys
import sysconfig
import venv
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

root = Path(__file__).resolve().parents[1] / 'data' / 'studio-pcm'
src = Path(sysconfig.get_path('purelib')).resolve()
if root.exists():
    raise SystemExit('已有专用语音环境。请先核查版本，避免覆盖。')
denied = {'funasr','kaldiio','torch-complex','modelscope','av','torchcodec'}
# Only the offline synthesis/recognition paths, no training, ASR toolkit or Gradio UI.
pending = ['voxcpm','torch','torchaudio','transformers','einops','pydantic',
           'tqdm','simplejson','sortedcontainers','soundfile','librosa','safetensors',
           'faster-whisper','numpy','addict','setuptools']
versions = {}
while pending:
    key = canonicalize_name(pending.pop())
    if key in denied:
        raise RuntimeError('Unexpected dependency: '+key)
    if key in versions:
        continue
    dist = metadata.distribution(key)
    versions[key] = dist.version
    if key == 'voxcpm':
        continue
    for entry in dist.requires or []:
        req = Requirement(entry)
        if key == 'faster-whisper' and canonicalize_name(req.name) == 'av':
            continue  # PCM-only adapter replaces the optional file decoder in this build.
        if not req.marker or req.marker.evaluate({'extra':''}):
            pending.append(req.name)
if versions['faster-whisper'] != '1.2.1':
    raise RuntimeError('Please revalidate PCM interface for this faster-whisper version')
venv.EnvBuilder(with_pip=False,symlinks=True).create(root)
target = root/'lib'/('python%d.%d'%sys.version_info[:2])/'site-packages'
for key in versions:
    dist = metadata.distribution(key)
    for item in dist.files or []:
        if '..' in item.parts or '__pycache__' in item.parts or item.suffix in ('.pyc','.pth') or item.is_absolute():
            continue
        path = item.locate()
        if not path.is_file() or not path.resolve().is_relative_to(src):
            continue
        dest = target / item
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path,dest)
# Adapt only the isolated copy; keep upstream copyright and license files.
adapter = target / 'faster_whisper/audio.py'
shutil.copy2(Path(__file__).with_name('pcm_input.py'), adapter)
info = target / 'faster_whisper-1.2.1.dist-info'
if not (info/'LICENSE').is_file():
    raise RuntimeError("Missing upstream license")
metadata_file = info / 'METADATA'
metadata_file.write_text(''.join(line for line in metadata_file.read_text().splitlines(True)
                                 if not line.startswith('Requires-Dist: av>=')))
record = info / 'RECORD'
with record.open(newline='') as handle:
    rows = list(csv.reader(handle))
for row in rows:
    if row[0] in (str(adapter.relative_to(target)), str(metadata_file.relative_to(target))):
        data = (target / row[0]).read_bytes()
        row[1] = 'sha256=' + base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip('=')
        row[2] = str(len(data))
with record.open('w', newline='') as handle:
    csv.writer(handle).writerows(rows)
(root/'MODIFICATIONS.txt').write_text('LifeOS Studio: faster-whisper 1.2.1 uses a PCM-only audio adapter. PyAV file decoding and its requirement removed. VoxCPM offline inference subset only. Not a full upstream installation.\n')
check = """
import importlib.util as u
for name in ['funasr','kaldiio','torch_complex','modelscope','av','torchcodec']:
    assert u.find_spec(name) is None,name
import torch,soundfile,faster_whisper,voxcpm
"""
subprocess.run([str(root/'bin/python'),'-I','-B','-c',check],check=True,env={**os.environ,'HF_HUB_OFFLINE':'1'})
subprocess.run([sys.executable, '-B', str(Path(__file__).with_name('audit_audio.py')), str(root)], check=True)
(root/'manifest.json').write_text(json.dumps(versions,sort_keys=True,indent=2))
print('Studio speech packages:',len(versions))
