"""Streaming time-scale modification for mono PCM16, no multimedia codecs."""
import re
import numpy as np

SPEED = 1.10


def spoken(text):
    text = re.sub(r"抖\s*音|dou\s*yin", "某音", text, flags=re.I)
    return re.sub(r"小\s*[红紅]\s*[书書]|xiao\s*hong\s*shu|\bxhs\b|\brednote\b", "某书", text, flags=re.I)


def faster(chunks, rate):
    """WSOLA. Match the next waveform near the target time, then crossfade.
    Uses decimated search at high sample rates to cut CPU load ~16x while keeping full-rate crossfade.
    """
    hop = round(rate * .020)
    radius = round(rate * .010)
    decim = 4 if rate >= 24000 else 1
    fade = (np.sin(np.arange(hop, dtype=np.float32) * (np.pi / (2 * hop))) ** 2).astype(np.float32)
    inv_fade = 1.0 - fade
    samples = np.empty(0, dtype=np.float32)
    base = total = written = 0
    tail = None

    def encode(data):
        return np.rint(data).clip(-32768, 32767).astype('<i2').tobytes()

    for raw in chunks:
        block = np.frombuffer(raw, dtype='<i2').astype(np.float32)
        if not len(block):
            continue
        samples = block if not len(samples) else np.concatenate((samples, block))
        total += len(block)
        while True:
            center = round(written * SPEED) - base
            if center + radius + 2 * hop > len(samples):
                break
            pos = center
            if tail is not None:
                lo = center - radius
                window = samples[lo:center + radius + hop]
                # Coarse search on decimated signal, then fine refine around peak.
                w_sub = window[::decim]
                t_sub = tail[::decim]
                h_sub = len(t_sub)
                energy = np.concatenate(([0.0], np.cumsum(w_sub * w_sub, dtype=np.float64)))
                norm = np.sqrt(np.maximum(1.0, energy[h_sub:] - energy[:-h_sub]))
                score = np.correlate(w_sub, t_sub, 'valid') / norm
                r_sub = radius / decim
                penalty = np.abs(np.arange(len(score)) - r_sub) * (np.linalg.norm(t_sub) + 1.0) * .03 / max(1.0, r_sub)
                best_sub = int(np.argmax(score - penalty)) * decim
                if decim > 1:
                    f_lo = max(0, best_sub - decim)
                    f_hi = min(2 * radius, best_sub + decim)
                    best_offset = f_lo
                    best_val = -1e30
                    for off in range(f_lo, f_hi + 1):
                        seg = window[off:off + hop]
                        val = float(np.dot(seg, tail))
                        if val > best_val:
                            best_val = val
                            best_offset = off
                    pos = lo + best_offset
                else:
                    pos = lo + best_sub
                out = tail * inv_fade + samples[pos:pos + hop] * fade
            else:
                out = samples[:hop]
            yield encode(out)
            written += hop
            tail = samples[pos + hop:pos + 2 * hop].copy()
            discard = round(written * SPEED) - radius - base
            if discard > 0:
                samples = samples[discard:]
                base += discard
    # End exactly at the last sample. Do not pad each network packet with silence.
    remaining = round(total / SPEED) - written
    if remaining > 0:
        out = samples[-remaining:].copy()
        if tail is not None:
            n = min(len(out), hop)
            out[:n] = tail[:n] * inv_fade[:n] + out[:n] * fade[:n]
        yield encode(out)
