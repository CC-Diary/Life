"""LifeOS Studio local adaptation for faster-whisper 1.2.1 (MIT, SYSTRAN).
Only predecoded mono float arrays from the Studio recorder are supported.
"""
import numpy as np


def decode_audio(*args, **kwargs):
    raise ValueError("Studio only accepts predecoded 16 kHz mono PCM arrays")


def pad_or_trim(array, length=3000, *, axis=-1):
    size = array.shape[axis]
    if size == length:
        return array
    index = [slice(None)] * array.ndim
    index[axis] = slice(0, length)
    if size > length:
        return array[tuple(index)]
    shape = list(array.shape)
    shape[axis] = length - size
    return np.concatenate((array, np.zeros(shape, dtype=array.dtype)), axis=axis)
