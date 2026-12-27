"""Studio's persistent offline narrator. stdout is only the frame protocol."""
from pathlib import Path
import re
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from speech_env import require_runtime
require_runtime(__file__)
import base64
import json
import time
from tempo import faster, spoken

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src/live'))
import voice as speaker
import numpy as np
import torch

pipe = speaker.pipe
engine, prompt, config, seed = speaker.load_voice()
CHUNK_BYTES = 65536


def clean_text(text):
    text = spoken(str(text or ''))
    text = re.sub(r'[\r\n\t]+', ' ', text)
    text = re.sub(r'[【】\[\]（）()《》<>“”"\'`*_#~|]+', ' ', text)
    text = re.sub(r'\s+', ' ', text).strip()
    return text


def synthesize(text):
    cleaned = clean_text(text)
    if not cleaned:
        raise ValueError('empty text')
    torch.manual_seed(seed)
    steps = 4
    with torch.inference_mode():
        wav, _, _ = engine.generate_with_prompt_cache(
            target_text=cleaned,
            prompt_cache=prompt,
            cfg_value=config['guidance'],
            inference_timesteps=steps,
            max_len=min(240, max(60, 6 * len(cleaned) + 24)),
            retry_badcase=True,
            retry_badcase_max_times=2,
        )
    samples = wav.squeeze(0).detach().cpu().numpy().flatten()
    if not samples.size or not np.isfinite(samples).all():
        raise ValueError('invalid audio')
    peak = float(np.max(np.abs(samples)))
    if peak < 0.001:
        raise ValueError('silent audio')
    scale = min(1.0, 0.96 / peak)
    raw = (np.clip(samples * scale, -1.0, 1.0) * 31784).astype('<i2').tobytes()
    out = b''.join(faster([raw], engine.sample_rate))
    for i in range(0, len(out), CHUNK_BYTES):
        yield out[i:i + CHUNK_BYTES]


for _ in synthesize('你好。'):
    pass
print('ready', engine.sample_rate, file=pipe, flush=True)
for line in sys.stdin:
    try:
        t = time.monotonic()
        total = 0
        first = 0.0
        for chunk in synthesize(json.loads(line)):
            if not total:
                first = time.monotonic() - t
            total += len(chunk)
            print(base64.b64encode(chunk).decode(), file=pipe, flush=True)
        if not total:
            raise ValueError()
        print(
            'end',
            round(first, 3),
            round(time.monotonic() - t, 3),
            round(total / 2 / engine.sample_rate, 3),
            file=pipe,
            flush=True,
        )
    except Exception:
        print('error', file=pipe, flush=True)
