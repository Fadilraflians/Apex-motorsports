"""Posisi duduk driver per mobil -> public/models/driver-seats.json.

Ruang koordinat sama seperti car-stage: mobil dipusatkan di x/z, roda di y=0, sisi terpanjang = 4 satuan,
depan mobil = +z. Kepala ditaruh di bawah titik atap tertinggi di atas kursi (kabin), pinggul di belakang-
bawahnya sesuai pose duduk; ukuran driver diperkecil bila atapnya terlalu rendah.

Hasil per file: {x, y, z} = posisi titik pinggul model driver, s = skala (satuan dunia per satuan model)."""
import json
import sys
from pathlib import Path

import numpy as np

from track_glb import Track

ROOT = Path(__file__).resolve().parent.parent
CARS = ROOT / 'public/cars'
META = json.loads((ROOT / 'public/models/race-driver-seated.json').read_text())
OUT = ROOT / 'public/models/driver-seats.json'

NOMINAL = 0.33          # satuan dunia per satuan model driver (tinggi berdiri ~1.43)
OPEN_COCKPIT = ('f1', 'amg_w14', 'amr23', 'sf23', 'mcl35m')
CENTRE_SEAT = OPEN_COCKPIT + ('mp4-x',)


def seat_for(path):
    t = Track(path)
    a, b, c, m = t.triangles()
    V = np.concatenate([a, b, c])
    lo, hi = V.min(0), V.max(0)
    size = hi - lo
    scale = 4 / size.max()
    P = np.column_stack([(V[:, 0] - (lo[0] + hi[0]) / 2) * scale, (V[:, 1] - lo[1]) * scale, (V[:, 2] - (lo[2] + hi[2]) / 2) * scale])
    width = size[0] * scale
    height = size[1] * scale
    single = any(k in path.stem.lower() for k in OPEN_COCKPIT)
    x = 0.0 if any(k in path.stem.lower() for k in CENTRE_SEAT) else 0.17 * width
    # profil atap di atas kursi
    band = P[np.abs(P[:, 0] - x) < 0.14]
    zs = np.arange(-1.3, 0.9, 0.05)
    top = np.array([band[(band[:, 2] >= z) & (band[:, 2] < z + 0.05), 1].max(initial=0) for z in zs])
    top = np.convolve(top, np.ones(3) / 3, mode='same')
    k = int(np.argmax(top))
    roof, head_z = float(top[k]), float(zs[k] + 0.025)
    hip_raw = np.array(META['hip'])
    y_min = META['bounds'][0][1]
    seated = META['headTop'] - y_min
    bottom = 0.10 if not single else 0.08
    s = min(NOMINAL, (roof - 0.05 - bottom) / seated)
    if single:
        # kokpit terbuka: helm menyembul sedikit di atas bodi
        s = NOMINAL * 0.92
    hip_y = bottom + (hip_raw[1] - y_min) * s
    hip_z = head_z - (META['headTopZ'] - hip_raw[2]) * s
    return {'x': round(x, 3), 'y': round(float(hip_y), 3), 'z': round(float(hip_z), 3), 's': round(float(s), 4),
            'roof': round(roof, 3), 'height': round(float(height), 3)}


def main():
    files = sys.argv[1:] or sorted(p.name for p in CARS.glob('*.glb'))
    seats = json.loads(OUT.read_text()) if OUT.exists() else {}
    for name in files:
        seats[name] = seat_for(CARS / name)
        print(name, seats[name], flush=True)
    OUT.write_text(json.dumps(seats, indent=1, sort_keys=True))


if __name__ == '__main__':
    main()
