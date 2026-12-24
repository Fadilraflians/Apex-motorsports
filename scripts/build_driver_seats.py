"""Posisi duduk driver per mobil -> public/models/driver-seats.json.

Ruang koordinat sama seperti car-stage: mobil dipusatkan di x/z, roda di y=0, sisi terpanjang = 4 satuan,
depan mobil = +z. Kepala ditaruh di bawah titik atap tertinggi di atas kursi (kabin), pinggul di belakang-
bawahnya sesuai pose duduk; ukuran driver diperkecil bila atapnya terlalu rendah.

Hasil per file: {x, y, z} = posisi titik pinggul model driver, s = skala (satuan dunia per satuan model),
wheel = setir mobil (pusat, titik genggam kiri/kanan, kemiringan) untuk IK lengan di lib/driver-model.ts.

Setir dicari dari peta kedalaman di depan driver (steering_wheel.py) atau dari nama materialnya; x kursi
disejajarkan dengan setir dan kursi digeser maju/mundur agar setir terjangkau dengan siku sedikit menekuk."""
import json
import sys
from pathlib import Path

import re

import numpy as np

from steering_wheel import find_wheel
from track_glb import Track

ROOT = Path(__file__).resolve().parent.parent
CARS = ROOT / 'public/cars'
META = json.loads((ROOT / 'public/models/race-driver-seated.json').read_text())
OUT = ROOT / 'public/models/driver-seats.json'

NOMINAL = 0.33          # satuan dunia per satuan model driver (tinggi berdiri ~1.43)
OPEN_COCKPIT = ('f1', 'amg_w14', 'amr23', 'sf23', 'mcl35m')
CENTRE_SEAT = OPEN_COCKPIT + ('mp4-x',)
CHIN = 1.40             # tinggi bawah helm pada model driver duduk (satuan model)
ARMS = META['arms']
REACH = 0.88            # jarak bahu-genggaman / panjang lengan yang dituju
# Setir yang materialnya bernama jelas (pusat diambil dari geometri material itu)
WHEEL_MATERIAL = {'amg_w14': r'^SW_|^sw_rot', 'mcl35m': r'st_wheel'}
# F1 lain: rerata W14 + MCL35M (ruang kursi), lebar genggaman setir F1 ~0.2
F1_WHEEL = {'centre': [0.0, 0.42, 0.37], 'half': 0.085, 'tilt': 20.0}
# Mobil yang setirnya tak terdeteksi: offset median dari 25 mobil yang terdeteksi (relatif pinggul)
ROAD_OFFSET = np.array([-0.035, 0.375, 0.179])
ROAD_HALF = 0.14
# Setir yang tak terdeteksi / salah tebak: diukur manual dari irisan kabin model (pusat, setengah lebar genggam, miring)
WHEEL_FIX = {
    'one-1': ([0.30, 0.62, 0.40], 0.14, 15.0),
    '600lt': ([0.275, 0.60, 0.35], 0.13, 15.0),
    'centodieci': ([0.29, 0.58, 0.57], 0.115, 15.0),
    'bolide': ([0.28, 0.555, 0.44], 0.08, 15.0),
    'mp4-x': ([0.0, 0.49, 0.41], 0.12, 15.0),
    'amr23': ([0.0, 0.50, 0.375], 0.085, 20.0),
    'sf23': ([0.0, 0.435, 0.435], 0.08, 20.0),
    'mcl35m': ([0.0, 0.43, 0.37], 0.085, 20.0),
}
# Kursi yang hasil profil atapnya meleset jauh: pinggul digeser bebas sampai jangkauan lengan pas (tanpa batas atap)
FREE_SEAT = ('one-1', 'mp4-x', 'sf90_xx')


def arm_lengths():
    r = {k: np.array(v) for k, v in ARMS['right'].items()}
    return np.linalg.norm(r['elbow'] - r['shoulder']) + np.linalg.norm(r['grip'] - r['elbow'])


def reach(hip, s, grip_r):
    """Jarak bahu kanan model ke genggaman kanan setir, dibagi panjang lengan."""
    hip_m = np.array(META['hip'])
    shoulder = np.array(hip) + (np.array(ARMS['right']['shoulder']) - hip_m) * s
    return np.linalg.norm(np.array(grip_r) - shoulder) / s / arm_lengths()


def solve_z(hip, s, grip_r, target=REACH):
    """Geser pinggul di z (maju +) agar jangkauan lengan = target."""
    lo, hi = -1.0, 1.0
    for _ in range(40):
        mid = (lo + hi) / 2
        # makin maju pinggul (z besar) makin dekat ke setir
        if reach((hip[0], hip[1], hip[2] + mid), s, grip_r) > target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def wheel_from_material(t, P_scale, pattern):
    ids = [i for i, mat in enumerate(t.materials) if re.search(pattern, mat.get('name', ''))]
    if not ids:
        return None
    pts = [P_scale(part['POSITION']) for part in t.parts if part['material'] in ids]
    V = np.concatenate(pts)
    lo, hi = V.min(0), V.max(0)
    c = (lo + hi) / 2
    return {'centre': [0.0, float(c[1]), float(c[2])], 'half': float((hi[0] - lo[0]) / 2 - 0.015), 'tilt': 20.0}


def seat_for(path):
    t = Track(path)
    a, b, c, m = t.triangles()
    V = np.concatenate([a, b, c])
    lo, hi = V.min(0), V.max(0)
    size = hi - lo
    scale = 4 / size.max()
    to_seat = lambda X: np.column_stack([(X[:, 0] - (lo[0] + hi[0]) / 2) * scale, (X[:, 1] - lo[1]) * scale, (X[:, 2] - (lo[2] + hi[2]) / 2) * scale]).astype(np.float32)
    P = to_seat(V)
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
    hip_y = None
    if single:
        # Kokpit terbuka: hanya helm yang menyembul. Dagu helm tepat di bawah tepi kokpit (bodi samping
        # di sisi kepala), tumit tetap di atas lantai; kokpit yang dangkal membuat driver sedikit lebih kecil.
        side = P[(np.abs(P[:, 0]) > 0.17) & (np.abs(P[:, 0]) < 0.32) & (P[:, 2] > head_z - 0.05) & (P[:, 2] < head_z + 0.25)]
        rim = float(np.percentile(side[:, 1], 95))
        floor = 0.03
        legs = hip_raw[1] - y_min
        chin = CHIN - hip_raw[1]
        s = min(NOMINAL * 0.92, (rim - 0.02 - floor) / (legs + chin))
        hip_y = rim - 0.02 - chin * s
    if hip_y is None:
        hip_y = bottom + (hip_raw[1] - y_min) * s
    hip_z = head_z - (META['headTopZ'] - hip_raw[2]) * s

    # ---- setir ----
    name = path.stem.lower()
    wheel, source = None, 'deteksi'
    for key, (centre, half, tilt) in WHEEL_FIX.items():
        if key in name:
            wheel, source = {'centre': list(centre), 'half': half, 'tilt': tilt}, 'manual'
    for key, pattern in WHEEL_MATERIAL.items() if wheel is None else ():
        if key in name:
            wheel, source = wheel_from_material(t, to_seat, pattern), 'material'
    if wheel is None and single:
        wheel, source = dict(F1_WHEEL), 'rerata F1'
    if wheel is None:
        found = find_wheel(to_seat(a), to_seat(b), to_seat(c), (x, hip_y, hip_z))
        ok = found is not None
        if ok:
            off = np.array(found['centre']) - (x, hip_y, hip_z)
            half = (found['grip'][1] - found['grip'][0]) / 2
            ok = (-0.09 <= off[0] <= 0.09 and 0.28 <= off[1] <= 0.48 and 0.0 <= off[2] <= 0.5
                  and 0.2 <= found['width'] <= 0.4 and 0.09 <= half <= 0.18)
        if ok:
            wheel = {'centre': found['centre'], 'half': half, 'tilt': float(np.clip(found['tilt'], 0, 35))}
        else:
            offset = ROAD_OFFSET * ([0, 1, 1] if any(k in name for k in CENTRE_SEAT) else 1)
            wheel, source = {'centre': list(np.array((x, hip_y, hip_z)) + offset), 'half': ROAD_HALF, 'tilt': 15.0}, 'perkiraan'
    cx, cy, cz = wheel['centre']
    if not any(k in name for k in CENTRE_SEAT):
        x = cx                                   # driver tepat di belakang setir
    grip_r = (cx + wheel['half'], cy, cz)
    shift = solve_z((x, hip_y, hip_z), s, grip_r)
    if single:
        # F1: driver maju sampai setir terjangkau; dagu tetap tepat di bawah tepi kokpit di posisi kepala baru
        hip_z += shift
        head_z = hip_z + (META['headTopZ'] - hip_raw[2]) * s
        side = P[(np.abs(P[:, 0]) > 0.17) & (np.abs(P[:, 0]) < 0.32) & (P[:, 2] > head_z - 0.05) & (P[:, 2] < head_z + 0.25)]
        if len(side):
            rim = float(np.percentile(side[:, 1], 95))
            s = min(NOMINAL * 0.92, (rim - 0.02 - 0.03) / ((hip_raw[1] - y_min) + (CHIN - hip_raw[1])))
            hip_y = rim - 0.02 - (CHIN - hip_raw[1]) * s
            hip_z += solve_z((x, hip_y, hip_z), s, grip_r)
    else:
        # mobil tertutup: maju/mundur sejauh perlu, selama helm masih di bawah atap (profil atap di x kursi baru)
        band = P[np.abs(P[:, 0] - x) < 0.12]
        head_up = (META['headTop'] - hip_raw[1]) * s
        head_back = (META['headTopZ'] - hip_raw[2]) * s

        def clear(dz):
            hz = hip_z + dz + head_back
            above = band[(band[:, 2] > hz - 0.07) & (band[:, 2] < hz + 0.07) & (band[:, 1] > hip_y + head_up * 0.6)]
            if not len(above):
                return False
            return float(np.percentile(above[:, 1], 10)) >= hip_y + head_up + 0.015
        free = any(k in name for k in FREE_SEAT)
        want = float(shift if free else np.clip(shift, -0.15, 0.35))
        step = -0.01 if want > 0 else 0.01
        dz = want
        while not free and abs(dz) > 1e-6 and not clear(dz):
            dz = dz + step if abs(dz) > 0.01 else 0.0
        hip_z += dz
    grips = [[round(cx - wheel['half'], 3), round(cy, 3), round(cz, 3)], [round(cx + wheel['half'], 3), round(cy, 3), round(cz, 3)]]
    return {'x': round(float(x), 3), 'y': round(float(hip_y), 3), 'z': round(float(hip_z), 3), 's': round(float(s), 4),
            'roof': round(roof, 3), 'height': round(float(height), 3),
            'wheel': {'c': [round(float(v), 3) for v in wheel['centre']], 'grip': grips, 'tilt': round(float(wheel['tilt']), 1),
                      'src': source, 'reach': round(float(reach((x, hip_y, hip_z), s, grip_r)), 2)}}


def main():
    files = sys.argv[1:] or sorted(p.name for p in CARS.glob('*.glb'))
    seats = json.loads(OUT.read_text()) if OUT.exists() else {}
    for name in files:
        seats[name] = seat_for(CARS / name)
        print(name, seats[name], flush=True)
        OUT.write_text(json.dumps(seats, indent=1, sort_keys=True))     # simpan tiap mobil (bisa dilanjutkan)


if __name__ == '__main__':
    main()
