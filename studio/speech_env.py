"""Require Studio's isolated local runtime, including when invoked by an older launcher."""
from pathlib import Path
import importlib.util
import os
import sys

def require_runtime(script):
    root = Path(__file__).resolve().parents[1] / 'data/studio-pcm'
    if not (root / 'manifest.json').is_file():
        raise RuntimeError('缺少独立语音环境，请运行 prepare_voice.py')
    if Path(sys.prefix).resolve() != root or not sys.flags.isolated:
        python = str(root / 'bin/python')
        os.execv(python, [python, '-I', '-B', '-u', str(Path(script).resolve())])
    for package in ('funasr','kaldiio','torch_complex','modelscope','av','torchcodec'):
        if importlib.util.find_spec(package) is not None:
            raise RuntimeError('语音环境隔离检查未通过')
