"""Mengolah suara mesin ElevenLabs menjadi loop bernada tetap untuk lib/race/audio.ts.

Tiap rekaman asli nadanya naik-turun. Di sini bagian yang paling bersih dipotong, nadanya diratakan
(supaya game bisa mengatur nada lewat RPM), kerasnya disamakan, lalu ujungnya disambung mulus.

Pakai: pip install numpy scipy soundfile
       python scripts/build_engine_loops.py <folder unduhan mp3>
Sumber: https://elevenlabs.io/sound-effects  (berkas: <CDN>/payloadcms/<nama>.mp3)
"""
import os
import sys

import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d
from scipy.signal import butter, sosfiltfilt, stft

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'audio', 'engines')
RATE = 32000
# nama: (berkas sumber, mulai, selesai, nada awal, nada akhir[, rangkai]) - nada 0 = tidak diratakan.
# Potongan tidak boleh memuat perpindahan gigi: nada yang melompat ikut "diratakan" dan berbunyi aneh tiap
# putaran loop. rangkai = susun ulang potongan pendek menjadi loop lebih panjang agar tidak terdengar berulang.
LOOPS = {
    'f1': ('5i1wc0oit1x-race-car-sfx-3', 2.7, 6.7, 232, 325),
    'flatplane-v8': ('enqlysno8w8-race-car-sfx-6', 1.7, 5.9, 212, 320),
    'v12': ('oo73jzdzfnd-car-revving-sfx-0', 2.1, 4.1, 215, 245),
    # Rekaman ini pindah gigi di detik 1,65: pakai hanya bagian sebelumnya.
    'twin-turbo-v8': ('jmb53vc9wgq', 0.62, 1.62, 280, 310, (0.42, 0.18, 0.6, 0.3)),
    'koenigsegg-v8': ('innam1cy8qj-car-motor-sfx-8', 2.2, 6.2, 130, 146),
    'w16': ('f1snayek7lu-car-motor-sfx-6', 7.2, 10.0, 88, 88),
    'classic-v12': ('cy2mdtr9en9', 3.2, 4.8, 225, 165),
    'idle-race': ('lzl6stihkrb-race-car-sfx-10', 1.0, 5.0, 0, 0),
    'idle-road': ('mmgfvy1a32a', 0.2, 2.8, 0, 0),
}


def ridge(x, rate, start, end):
    """Ikuti garis nada terkuat di sekitar perkiraan awal->akhir."""
    f, t, s = stft(x, rate, nperseg=4096, noverlap=4096 - 256, nfft=16384)
    power = np.abs(s)
    guess = np.linspace(start, end, len(t))
    for width in (0.22, 0.10, 0.06):
        found = np.empty(len(t))
        for i, g in enumerate(guess):
            band = (f > g * (1 - width)) & (f < g * (1 + width))
            weight = power[band, i] ** 4
            found[i] = (f[band] * weight).sum() / max(weight.sum(), 1e-20)
        guess = gaussian_filter1d(found, 6)
    return t, guess


def best_join(x, head, fade, search):
    """Titik potong di ujung x yang gelombangnya paling sefase dengan `head`."""
    best, at_best = -9.0, len(x) - fade
    for at in range(len(x) - fade - search, len(x) - fade):
        piece = x[at:at + fade]
        score = float(head @ piece / np.sqrt((head @ head) * (piece @ piece) + 1e-20))
        if score > best:
            best, at_best = score, at
    return best, at_best


def crossfade(tail, head, best):
    ramp = np.linspace(0, 1, len(head))
    # gelombang yang mirip dijumlah linear, yang acak dijumlah setara daya
    mix = np.sqrt(ramp ** 2 + (1 - ramp) ** 2 + 2 * max(best, 0) * ramp * (1 - ramp))
    return (tail * (1 - ramp) + head * ramp) / mix


def rearrange(x, starts):
    """Sambung ulang potongan x yang dimulai di tiap pecahan `starts`, masing-masing di titik paling sefase."""
    fade, search = int(0.08 * RATE), int(0.03 * RATE)
    out = x.copy()
    for start in starts:
        piece = x[int(start * len(x)):]
        best, at = best_join(out, piece[:fade], fade, search)
        out = np.concatenate([out[:at], crossfade(out[at:at + fade], piece[:fade], best), piece[fade:]])
    return out


def build(folder, name, source, a, b, start, end, starts=()):
    x, rate = sf.read(os.path.join(folder, source + '.mp3'))
    x = x.mean(axis=1) if x.ndim > 1 else x
    x = x[int(a * rate):int(b * rate)]
    pitch = 0.0
    if start:
        t, curve = ridge(x, rate, start, end)
        pitch = float(np.median(curve))
        # waktu baru: laju baca berbanding terbalik dengan nada, sehingga nadanya rata
        speed = np.interp(np.arange(len(x)) / rate, t, curve) / pitch
        phase = np.concatenate([[0], np.cumsum(speed)[:-1]])
        count = int(phase[-1] * RATE / rate)
        x = np.interp(np.interp(np.arange(count, dtype=float) * rate / RATE, phase, np.arange(len(x))), np.arange(len(x)), x)
    else:
        count = int(len(x) * RATE / rate)
        x = np.interp(np.arange(count, dtype=float) * rate / RATE, np.arange(len(x)), x)
    x = sosfiltfilt(butter(2, 35, 'high', fs=RATE, output='sos'), x)
    level = np.sqrt(gaussian_filter1d(x ** 2, RATE * 0.12, mode='nearest'))
    x = x / np.maximum(level, level.max() * 0.1)
    if starts:
        x = rearrange(x, starts)

    # titik sambung: geser ujung agar gelombangnya sefase dengan awal, lalu silangkan
    fade = int(0.22 * RATE)
    head = x[:fade]
    best, tail = best_join(x, head, fade, int(0.06 * RATE))
    loop = x[:tail].copy()
    loop[:fade] = crossfade(x[tail:tail + fade], head, best)
    loop *= 0.16 / np.sqrt((loop ** 2).mean())
    loop = np.tanh(loop * 1.1) / 1.1
    path = os.path.join(OUT, name + '.wav')
    sf.write(path, loop, RATE, subtype='PCM_16')
    print(f'{name:14s} {len(loop) / RATE:.2f}s nada {pitch:.0f} Hz  sambungan {best:.2f}  puncak {abs(loop).max():.2f}  {os.path.getsize(path) // 1024} KB')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[2:]  # opsional: nama loop yang dibuat ulang saja
    for loop_name, values in LOOPS.items():
        if not only or loop_name in only:
            build(sys.argv[1], loop_name, *values)
