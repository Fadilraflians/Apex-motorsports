"""Foto langit dan tekstur tanah -> public/scenery, dipakai lib/race/arena.ts dan lib/race/surface.ts.

Pakai: python scripts/build_scenery.py <folder unduhan>
Bahan (semua CC0, bebas dipakai): langit HDRI 4K dari polyhaven.com (nama di SKIES), aspal `asphalt_pit_lane` dan
`aerial_asphalt_01` 2K dari polyhaven.com, rumput `Grass004` 1K dari ambientcg.com.

Hasil:
  langit-<nama>.webp   setengah bola atas (ketinggian LOW..90 derajat), siap tampil; langit-<nama>-s.webp untuk HP
  langit.json          arah matahari di foto dan warna cakrawala keliling (untuk kabut yang menyatu dengan langit)
  aspal.jpg            R = terang butiran, G/B = kemiringan permukaan (0,5 = netral)
  noda.webp            noda dan bekas ban skala besar, abu-abu (0,5 = netral)
  rumput.webp          warna rumput dibagi rata-ratanya (0,5 = netral)
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / 'public' / 'scenery'
LOW = -4.0
# nama: berkas, terang rata-rata langit yang dituju (linear), kejenuhan warna, tebal dan warna udara di cakrawala
SKIES = {
    'cerah': ('kloofendal_48d_partly_cloudy_puresky', 0.5, 0.95, 0.62, (0.80, 0.87, 0.95)),
    'berawan': ('kloofendal_overcast_puresky', 0.72, 0.8, 0.5, (0.80, 0.82, 0.85)),
    'senja': ('kloppenheim_06_puresky', 0.36, 1.25, 0.3, (0.95, 0.72, 0.50)),
    'hujan': ('overcast_soil_puresky', 0.36, 0.7, 0.45, (0.60, 0.63, 0.66)),
}


def srgb(x):
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def film(x):
    """Kurva seperti film: bagian terang melandai pelan, awan tidak terbakar putih."""
    return x * (1 + x / 9) / (1 + x * 0.82)


def sky(name, file, target, colour, haze, air):
    hdr = cv2.imread(str(SRC / f'{file}.hdr'), cv2.IMREAD_UNCHANGED)[:, :, ::-1].astype(np.float64)
    h, w = hdr.shape[:2]
    lum = hdr @ [0.2126, 0.7152, 0.0722]
    # Matahari: titik berat bagian paling terang di atas cakrawala.
    blur = cv2.GaussianBlur(lum[:h // 2], (0, 0), 12)
    y, x = np.unravel_index(blur.argmax(), blur.shape)
    height = 90 - (y + 0.5) / h * 180
    turn = ((x + 0.5) / w - 0.5) * 360
    rows = int(round((90 - LOW) / 180 * h))
    top = hdr[:rows]
    weight = np.cos(np.radians(90 - (np.arange(rows) + 0.5) / h * 180))[:, None]
    usual = np.minimum(lum[:rows], np.percentile(lum[:rows], 97))
    gain = target / ((usual * weight).sum() / (weight.sum() * w))
    seen = film(top * gain)
    grey = (seen @ [0.2126, 0.7152, 0.0722])[:, :, None]
    seen = np.clip(grey + (seen - grey) * colour, 0, 1)
    # Udara tebal di dekat cakrawala, lebih pucat daripada foto dari dataran tinggi.
    rise = np.maximum(0, 90 - (np.arange(rows) + 0.5) / h * 180)[:, None, None]
    mixed = haze * np.exp(-rise / 7)
    seen = seen * (1 - mixed) + np.array(air) ** 2.2 * mixed
    picture = Image.fromarray((srgb(seen) * 255 + 0.5).astype(np.uint8))
    picture.resize((4096, 1024), Image.LANCZOS).save(OUT / f'langit-{name}.webp', quality=84, method=6)
    picture.resize((2048, 512), Image.LANCZOS).save(OUT / f'langit-{name}-s.webp', quality=84, method=6)
    # Warna cakrawala: 1..6 derajat di atas garis, dihaluskan keliling.
    a, b = int((90 - 6) / 180 * h), int((90 - 1) / 180 * h)
    ring = srgb(seen[a:b].mean(0))
    ring = np.stack([cv2.GaussianBlur(np.tile(ring[:, k], 3)[None].astype(np.float32), (0, 0), w / 40)[0, w:2 * w] for k in range(3)], 1)
    ring = ring.reshape(64, w // 64, 3).mean(1)
    print(name, 'matahari', round(turn, 1), round(height, 1), 'cakrawala', ring.mean(0).round(2))
    return {'sun': [round(float(turn), 2), round(float(height), 2)], 'horizon': [[round(float(v), 3) for v in c] for c in ring]}


def even(image, sigma):
    """Bagi dengan rata-rata setempat supaya ubinnya tidak tampak berulang."""
    pad = int(sigma * 3)
    wrapped = np.pad(image, ((pad, pad), (pad, pad), (0, 0)), mode='wrap')
    soft = cv2.GaussianBlur(wrapped, (0, 0), sigma).reshape(wrapped.shape)
    return image / np.maximum(soft[pad:-pad, pad:-pad], 1e-3)


def linear(path, size):
    image = np.asarray(Image.open(path).convert('RGB').resize((size, size), Image.LANCZOS)) / 255
    return np.where(image <= 0.04045, image / 12.92, ((image + 0.055) / 1.055) ** 2.4)


def ground():
    tar = even((linear(SRC / 'asphalt_pit_lane_diff.jpg', 1024) @ [0.2126, 0.7152, 0.0722])[:, :, None], 60)[:, :, 0]
    slope = np.asarray(Image.open(SRC / 'asphalt_pit_lane_nor_gl.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS)) / 255
    packed = np.stack([np.clip(tar * 0.5, 0, 1), slope[:, :, 0], slope[:, :, 1]], 2)
    Image.fromarray((packed * 255 + 0.5).astype(np.uint8)).save(OUT / 'aspal.jpg', quality=84, subsampling=0)
    spots = even((linear(SRC / 'aerial_asphalt_01_diff.jpg', 1024) @ [0.2126, 0.7152, 0.0722])[:, :, None], 160)[:, :, 0]
    Image.fromarray((np.clip(spots * 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / 'noda.webp', quality=80, method=6)
    turf = linear(SRC / 'rumput.jpg', 1024)
    turf = even((turf @ [0.2126, 0.7152, 0.0722])[:, :, None], 80) * turf / np.maximum((turf @ [0.2126, 0.7152, 0.0722])[:, :, None], 1e-3)
    turf = turf / turf.mean((0, 1))
    grey = (turf @ [0.2126, 0.7152, 0.0722])[:, :, None]
    turf = np.maximum(grey + (turf - grey) * 0.35, 0)
    Image.fromarray((np.clip(turf * 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / 'rumput.webp', quality=80, method=6)


OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'langit.json').write_text(json.dumps({'low': LOW, 'skies': {name: sky(name, *spec) for name, spec in SKIES.items()}}, separators=(',', ':')))
ground()
for path in sorted(OUT.iterdir()):
    print(path.name, path.stat().st_size // 1024, 'KB')
