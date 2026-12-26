"""Livery untuk 5 pilihan driver -> public/models/drivers/<id>-{suit,helmet,gloves}.webp.

Sumber: tekstur di public/models/race-driver-seated.glb (dibangun dari "Mobil Sport/driver" lewat
build_seated_driver.py). Warna merah pakaian/helm/sarung tangan diganti warna utama driver, bagian putih
boleh diganti warna aksen, dan biru di sarung tangan diganti warna kedua. Bayangan dan lipatan kain
dipertahankan karena warna baru dikalikan dengan kecerahan aslinya.

Driver 'rosso' memakai warna asli; hanya bayangan hitam di bajunya yang diterangkan. Data driver lain (nama,
warna rambut, postur) ada di lib/drivers.ts; warna di sini harus sama dengan 'suit'/'accent'/'glove' di sana.

Bayangan yang dilukis di baju aslinya nyaris hitam di sisi dalam lengan dan paha: pantas untuk driver duduk di
kokpit gelap, tapi jadi noda saat lengan diangkat. Baju diterangkan di sana (lift), lipatannya tetap ada.

Pakai: python scripts/build_driver_variants.py      (numpy + Pillow)
"""
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'public/models/race-driver-seated.glb'
OUT = ROOT / 'public/models/drivers'

# id: (utama, aksen untuk bagian putih atau None, kedua untuk biru sarung tangan)
VARIANTS = {
    'rosso': (None, None, None),
    'azzurro': ('#2f6fe6', None, '#0c1a3c'),
    'merah-putih': ('#f1f1f3', '#d3122c', '#d3122c'),
    'magenta': ('#d81b72', '#ffd9ea', '#1a1016'),
    'smeraldo': ('#0f7048', '#d7b472', '#0b2a1d'),
}
# Material glTF -> nama berkas
IMAGES = {'RT_DriverSuit': 'suit', 'RT_Helemt': 'helmet', 'RT_Gloves': 'gloves'}


def hex_rgb(value):
    return np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], float) / 255


def read_images():
    data = SRC.read_bytes()
    n = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + n])
    binary = data[20 + n + 8:]
    found = {}
    for material in doc['materials']:
        key = IMAGES.get(material['name'])
        if not key:
            continue
        texture = doc['textures'][material['pbrMetallicRoughness']['baseColorTexture']['index']]
        view = doc['bufferViews'][doc['images'][texture['source']]['bufferView']]
        start = view.get('byteOffset', 0)
        found[key] = Image.open(io.BytesIO(binary[start:start + view['byteLength']])).convert('RGB')
    return found


def hsv(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    delta = mx - mn
    sat = np.where(mx > 1e-6, delta / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    d = np.maximum(delta, 1e-6)
    hue = np.select([mx == r, mx == g], [((g - b) / d) % 6, (b - r) / d + 2], (r - g) / d + 4) * 60
    return hue, sat, mx


# Panel samping abu tua pada baju (kotak u0, v0, u1, v1): bagian desain, bukan garis putih yang ternoda.
SIDE_PANELS = [(0.165, 0.03, 0.225, 0.345), (0.43, 0.03, 0.495, 0.345)]


def blur(plane, radius):
    """Pengabur halus: tiga kali rata-rata kotak (mendekati Gauss)."""
    radius = max(1, round(radius))
    for axis in (0, 1) * 3:
        padded = np.pad(plane, [(radius + 1, radius) if k == axis else (0, 0) for k in (0, 1)], mode='edge').cumsum(axis)
        n = plane.shape[axis]
        plane = (np.take(padded, np.arange(n) + 2 * radius + 1, axis) - np.take(padded, np.arange(n), axis)) / (2 * radius + 1)
    return plane


def lift(image):
    """Terangkan bayangan hitam di kain baju: warna kain diambil dari sekitarnya, gelapnya dibatasi."""
    rgb = np.asarray(image, float) / 255
    size = image.size[0]
    _, sat, val = hsv(rgb)
    # Warna kain di sekitar tiap piksel; piksel terang berbobot besar, jadi bayangan memakai warna kain sebelahnya.
    weight = np.clip(val, 0.02, 1) ** 2 * np.clip(sat * 1.6, 0.05, 1)
    total = blur(weight, size * 0.03)
    around = np.stack([blur(rgb[..., c] * weight, size * 0.03) for c in range(3)], -1) / np.maximum(total, 1e-6)[..., None]
    _, around_sat, around_val = hsv(around)
    cloth = around / np.maximum(around_val, 1e-6)[..., None]
    raised = np.maximum(val, np.where(val < 0.64, 0.36 + val * 0.4375, val))
    # Hanya kain berwarna (bukan garis putih, tulisan, atau manset hitam) dan bukan panel samping.
    share = np.clip((around_sat - 0.45) / 0.2, 0, 1) * np.where(sat > 0.35, 1, np.clip((0.22 - val) / 0.12, 0, 1) * 0.55)
    v, u = np.mgrid[0:rgb.shape[0], 0:rgb.shape[1]] / size
    for u0, v0, u1, v1 in SIDE_PANELS:
        share = np.where((u > u0) & (u < u1) & (v > v0) & (v < v1) & (sat < 0.4), 0, share)
    # Manset dan sol sepatu memang hitam.
    share = np.where((v > 0.49) & (v < 0.76) & (u > 0.3) & (u < 0.67), 0, share)
    share = blur(share, size * 0.001)
    out = rgb * (1 - share[..., None]) + cloth * raised[..., None] * share[..., None]
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))


def recolour(image, main, accent, second, panels=False, suit=False):
    rgb = np.asarray(image, float) / 255
    hue, sat, val = hsv(rgb)
    hue_gap = lambda centre: np.abs((hue - centre + 180) % 360 - 180)
    ramp = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1)
    out = rgb.copy()

    def paint(weight, colour, reference):
        # Warna baru mengikuti kecerahan asli: lipatan dan bayangan tetap terlihat.
        shade = (np.clip(val / reference, 0, 1.25) ** 0.65)[..., None]
        target = np.clip(hex_rgb(colour) * shade, 0, 1)
        nonlocal out
        out = out * (1 - weight[..., None]) + target * weight[..., None]

    if main is None:
        return image
    red = ramp(sat, 0.28, 0.5) * ramp(-hue_gap(0), -32, -18)
    paint(red, main, 0.86)
    if second:
        blue = ramp(sat, 0.3, 0.5) * ramp(-hue_gap(228), -40, -25)
        paint(blue, second, 0.6)
    if accent:
        if suit:
            # Garis lengan, garis kaki, dan bahu: lipatan abu-abunya ikut diwarnai (dulu belang aksen dan abu-abu).
            white = ramp(-sat, -0.24, -0.14) * ramp(val, 0.2, 0.34)
            v, u = np.mgrid[0:val.shape[0], 0:val.shape[1]] / val.shape[0]
            for u0, v0, u1, v1 in SIDE_PANELS:
                white = np.where((u > u0) & (u < u1) & (v > v0) & (v < v1), 0, white)
        else:
            white = ramp(-sat, -0.16, -0.08) * ramp(val, 0.72, 0.85)
        paint(white, accent, 0.95)
    if panels:
        # Helm: panel abu-abu tengah ikut warna utama agar tiap helm mudah dibedakan.
        grey = ramp(-sat, -0.14, -0.06) * ramp(val, 0.3, 0.42) * ramp(-val, -0.7, -0.6)
        paint(grey * 0.85, main, 0.62)
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    images = read_images()
    images['suit'] = lift(images['suit'])
    for variant, (main_colour, accent, second) in VARIANTS.items():
        for key, image in images.items():
            result = recolour(image, main_colour, accent, second if key == 'gloves' else None, panels=key == 'helmet', suit=key == 'suit')
            target = OUT / f'{variant}-{key}.webp'
            result.save(target, 'WEBP', quality=86, method=6)
            print(f'{target.relative_to(ROOT)}  {target.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
