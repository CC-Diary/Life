"""One offline speaker per process, anchored to Friday's synthetic greeting."""
import base64
import hashlib
import io
import json
from pathlib import Path
import sys

pipe = sys.stdout
sys.stdout = sys.stderr
import numpy as np
import soundfile as sf
import torch
from voxcpm import VoxCPM


def load_voice():
    folder = Path(__file__).resolve().parents[2] / "voices"
    voice = json.loads((folder / "default.json").read_text(encoding="utf-8"))
    config = voice["narration"]
    preview = voice["preview"]
    reference = folder / preview["file"]
    if hashlib.sha256(reference.read_bytes()).hexdigest() != config["referenceSha256"]:
        raise ValueError("Friday voice reference changed")
    engine = VoxCPM.from_pretrained(
        config["model"], load_denoiser=False, local_files_only=True,
        optimize=False, device="mps",
    ).tts_model
    torch.manual_seed(voice["seed"])
    with torch.inference_mode():
        prompt = engine.build_prompt_cache(
            reference_wav_path=str(reference),
            prompt_wav_path=str(reference),
            prompt_text=preview["text"],
        )
    return engine, prompt, config, voice["seed"]


def render(text):
    torch.manual_seed(seed)
    wav, _, _ = engine.generate_with_prompt_cache(
        target_text=" ".join(text.split()),
        prompt_cache=prompt,
        cfg_value=config["guidance"],
        inference_timesteps=config["steps"],
        max_len=min(420, max(90, len(text) * 6 + 24)),
        retry_badcase=True,
        retry_badcase_max_times=2,
    )
    samples = wav.squeeze(0).cpu().numpy().flatten()
    peak = np.max(np.abs(samples))
    if not np.isfinite(peak) or peak < .001:
        raise ValueError("empty audio")
    # Preserve the natural level between sentences. Only attenuate peaks.
    buf = io.BytesIO()
    sf.write(buf, samples * min(1, .97 / peak), engine.sample_rate,
             format="WAV", subtype="PCM_16")
    return base64.b64encode(buf.getvalue()).decode("ascii")


if __name__ == "__main__":
    engine, prompt, config, seed = load_voice()
    for line in sys.stdin:
        try:
            print(render(json.loads(line)), file=pipe, flush=True)
        except Exception:
            print("error", file=pipe, flush=True)
