"""Local CPU transcription. Input is mono 16 kHz PCM, never a path or URL."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from speech_env import require_runtime
require_runtime(__file__)
import base64
import json
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4,
                     local_files_only=True)

def transcribe(line):
    data = base64.b64decode(line.strip(), validate=True)
    if len(data) > 32_000 * 31:
        raise ValueError()
    samples = np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768
    segments, _ = model.transcribe(
        samples, language="zh", beam_size=1, condition_on_previous_text=False,
        vad_filter=True, vad_parameters={"min_silence_duration_ms": 550},
        initial_prompt="你好，星期五。", max_new_tokens=300,
    )
    return "".join(s.text for s in segments if s.no_speech_prob < 0.65
                   and s.avg_logprob > -1.05).strip()

for line in sys.stdin.buffer:
    try:
        print(json.dumps({"text": transcribe(line)}), flush=True)
    except Exception:
        print("{}", flush=True)
