"""Run with data/studio-pcm/bin/python -I -B studio/check_pcm.py."""
import base64
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
import soundfile as sf
sys.path.insert(0, str(Path(__file__).resolve().parent))
from speech_env import require_runtime
require_runtime(__file__)
from tempo import faster, SPEED
from faster_whisper.audio import pad_or_trim, decode_audio

def tempo(x, rate, step):
    return np.frombuffer(b''.join(faster((x[i:i+step].tobytes()
            for i in range(0, len(x), step)), rate)), dtype='<i2')

for rate in (24000, 48000):
    tone = np.rint(np.sin(np.arange(rate*2)*2*np.pi*175/rate)*12000).astype('<i2')
    result = tempo(tone, rate, 811)
    assert np.array_equal(result,tempo(tone,rate,len(tone)))
    assert len(result)==round(len(tone)/SPEED)
    pitch = np.argmax(abs(np.fft.rfft(result)))*rate/len(result)
    assert abs(pitch-175)<1, pitch
    assert not tempo(np.zeros(rate,dtype='<i2'),rate,501).any()
    print('Tone test',rate,round(pitch,2),'Hz')
for n in [0,1,59,900,960,1200,2400,2401,3840,7800]:
    assert len(tempo(np.zeros(n,dtype='<i2'),48000,129))==round(n/SPEED)
assert pad_or_trim(np.ones((2,4)),5).shape==(2,5)
assert pad_or_trim(np.ones((2,4)),1,axis=0).shape==(1,4)
try:
    decode_audio('ignored')
except ValueError:
    pass
else:
    raise AssertionError('unexpected file decoder')
studio=Path(__file__).resolve().parent
x,sr=sf.read(studio.parent/'voices/friday/preview.wav',dtype='int16')
quick=tempo(x,sr,3840)
print('Friday greeting',len(x)/sr,round(len(quick)/sr,3))
data=[]
for raw in (x,quick,np.zeros(sr,dtype='<i2')):
    pcm=np.interp(np.arange(0,len(raw),sr/16000),np.arange(len(raw)),raw).astype('<i2')
    data.append(base64.b64encode(pcm.tobytes()))
lines=subprocess.check_output([sys.executable,'-I','-B',str(studio/'listen.py')],
    input=b'\n'.join(data)+b'\n',timeout=60).splitlines()
words=[json.loads(s)['text'] for s in lines]
print(words)
assert len(words)==3 and not words[-1] and all('星期五' in w and '安排' in w for w in words[:2])
