"""Livery untuk 5 pilihan driver -> public/models/drivers/<id>-{suit,helmet,gloves}.webp.

Sumber: tekstur di public/models/race-driver-seated.glb (dibangun dari "Mobil Sport/driver" lewat
build_seated_driver.py). Warna merah pakaian/helm/sarung tangan diganti warna utama driver, bagian putih
boleh diganti warna aksen, dan biru di sarung tangan diganti warna kedua. Bayangan dan lipatan kain
dipertahankan karena warna baru dikalikan dengan kecerahan aslinya.

Driver 'rosso' memakai tekstur asli (tidak dibuat ulang). Data driver lain (nama, warna rambut, postur)
ada di lib/drivers.ts; warna di sini harus sama dengan warna 'suit'/'accent'/'glove' di sana.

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


def recolour(image, main, accent, second, panels=False):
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

    red = ramp(sat, 0.28, 0.5) * ramp(-hue_gap(0), -32, -18)
    paint(red, main, 0.86)
    if second:
        blue = ramp(sat, 0.3, 0.5) * ramp(-hue_gap(228), -40, -25)
        paint(blue, second, 0.6)
    if accent:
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
    for variant, (main_colour, accent, second) in VARIANTS.items():
        for key, image in images.items():
            result = recolour(image, main_colour, accent, second if key == 'gloves' else None, panels=key == 'helmet')
            target = OUT / f'{variant}-{key}.webp'
            result.save(target, 'WEBP', quality=86, method=6)
            print(f'{target.relative_to(ROOT)}  {target.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
