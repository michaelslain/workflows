#!/usr/bin/env python3
"""Analyse raw f32 stereo impulse responses from the render harness.

Reports objective metrics and draws a spectrogram PNG, so audio quality can be
judged from measurement and from looking at a picture, rather than from someone
describing what they heard.
"""
import sys, math
import numpy as np
from PIL import Image

FS = 44100.0

def load(path):
    x = np.fromfile(path, dtype=np.float32)
    return x.reshape(-1, 2)

def rt60(mono, fs=FS):
    """Schroeder backward integration -> time for -60 dB."""
    e = mono.astype(np.float64) ** 2
    sch = np.cumsum(e[::-1])[::-1]
    if sch[0] <= 0:
        return float('nan')
    db = 10.0 * np.log10(np.maximum(sch / sch[0], 1e-300))
    # fit over the -5 .. -35 dB region, extrapolate to -60
    try:
        i1 = int(np.argmax(db <= -5.0))
        i2 = int(np.argmax(db <= -35.0))
        if i2 <= i1:
            return float('nan')
        t = np.arange(i1, i2) / fs
        slope, _ = np.polyfit(t, db[i1:i2], 1)
        return -60.0 / slope if slope < 0 else float('nan')
    except Exception:
        return float('nan')

def spectral_centroid(mono, fs=FS):
    w = np.hanning(len(mono))
    mag = np.abs(np.fft.rfft(mono * w))
    f = np.fft.rfftfreq(len(mono), 1.0 / fs)
    s = mag.sum()
    return float((f * mag).sum() / s) if s > 0 else float('nan')

def modal_peaks(mono, fs=FS, n=6):
    w = np.hanning(len(mono))
    mag = np.abs(np.fft.rfft(mono * w))
    f = np.fft.rfftfreq(len(mono), 1.0 / fs)
    band = (f > 20) & (f < 8000)
    mag, f = mag[band], f[band]
    if mag.size == 0:
        return []
    # local maxima, strongest first
    idx = [i for i in range(1, len(mag) - 1) if mag[i] > mag[i-1] and mag[i] > mag[i+1]]
    idx.sort(key=lambda i: -mag[i])
    return [round(float(f[i]), 1) for i in idx[:n]]

def hf_ratio(mono, fs=FS):
    """Energy above 5 kHz relative to total -- aliasing/graininess shows up here."""
    mag = np.abs(np.fft.rfft(mono * np.hanning(len(mono)))) ** 2
    f = np.fft.rfftfreq(len(mono), 1.0 / fs)
    tot = mag.sum()
    return float(mag[f > 5000].sum() / tot) if tot > 0 else float('nan')

def spectrogram_png(mono, path, fs=FS, win=1024, hop=256, height=360):
    n = (len(mono) - win) // hop
    n = max(n, 1)
    w = np.hanning(win)
    cols = []
    for i in range(n):
        seg = mono[i*hop : i*hop+win]
        if len(seg) < win:
            break
        mag = np.abs(np.fft.rfft(seg * w))
        db = 20.0 * np.log10(np.maximum(mag, 1e-12))
        cols.append(db)
    if not cols:
        return
    S = np.array(cols).T                      # freq x time
    S = S[: S.shape[0] // 2]                  # 0 .. ~11 kHz is where the action is
    lo, hi = -120.0, S.max()
    S = np.clip((S - lo) / max(hi - lo, 1e-9), 0, 1)
    # resample frequency axis to fixed height, flip so low freq is at the bottom
    idx = np.linspace(0, S.shape[0] - 1, height).astype(int)
    S = S[idx][::-1]
    # simple perceptual ramp: black -> blue -> cyan -> white
    rgb = np.zeros((S.shape[0], S.shape[1], 3), dtype=np.uint8)
    rgb[..., 2] = np.clip(S * 3.0, 0, 1) * 255
    rgb[..., 1] = np.clip(S * 1.8 - 0.4, 0, 1) * 255
    rgb[..., 0] = np.clip(S * 1.5 - 0.8, 0, 1) * 255
    Image.fromarray(rgb).save(path)

if __name__ == '__main__':
    print(f"{'file':<26} {'peak':>9} {'rms':>9} {'RT60 s':>8} {'centroid Hz':>12} {'HF>5k':>8}  modes (Hz)")
    for path in sys.argv[1:]:
        x = load(path)
        mono = x.mean(axis=1)
        name = path.split('/')[-1]
        print(f"{name:<26} {np.abs(x).max():>9.5f} {np.sqrt((mono**2).mean()):>9.6f} "
              f"{rt60(mono):>8.3f} {spectral_centroid(mono):>12.1f} {hf_ratio(mono):>8.4f}  "
              f"{modal_peaks(mono)}")
