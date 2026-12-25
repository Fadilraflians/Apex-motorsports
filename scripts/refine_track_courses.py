"""Rapikan data lintasan public/tracks/3d/{id}.json langsung dari model game public/tracks/3d/{id}.glb.

1. Lurusan: goyangan pendek garis tengah (ikut melebar/menyempitnya aspal di runoff, mulut pit, kotak grid)
   dihaluskan di bagian berlengkung kecil, sehingga lurusan benar-benar lurus. Tikungan tidak tersentuh.
   Lebar jalan, dinding, dan lajur kotak grid dikoreksi dengan pergeseran yang sama (dunia tidak bergeser).
2. Permukaan: tinggi melintang diambil ulang dari segitiga model setiap 1 m (dulu 2,5 m) sampai dinding,
   sehingga kerb, rumput, dan runoff di tepi aspal tidak lagi lebih tinggi dari permukaan fisika
   (mobil tidak tampak tenggelam saat keluar aspal).

Pakai: python scripts/refine_track_courses.py [id ...]   (butuh numpy, scipy)
       Jalankan lagi setiap kali build_track_models.py membuat ulang JSON lintasan.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent / 'public' / 'tracks' / '3d'
LATERAL = np.arange(-30, 30.01, 1.0)
MAX_SHIFT = 2.5      # pergeseran garis tengah maksimum (m)
STEP_LIMIT = 0.45    # perubahan tinggi maksimum antar sampel 1 m saat menyapu ke luar (lebih = dinding/atap)
CELL = 3.0


def load_triangles(path):
    """Semua segitiga menghadap atas dari GLB (koordinat dunia)."""
    data = path.read_bytes()
    length = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + length])
    binary = 20 + length + 8

    def accessor(i):
        a = gltf['accessors'][i]
        view = gltf['bufferViews'][a['bufferView']]
        dtype = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        size = np.dtype(dtype).itemsize
        stride = view.get('byteStride', 0) or size * k
        offset = binary + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        raw = np.frombuffer(data, dtype=np.uint8, count=stride * (a['count'] - 1) + size * k, offset=offset)
        out = np.lib.stride_tricks.as_strided(raw.view(dtype), shape=(a['count'], k), strides=(stride, size)).astype(np.float64)
        if a.get('normalized'):
            out /= {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}[dtype]
        return out

    def matrix(node):
        if 'matrix' in node:
            return np.array(node['matrix']).reshape(4, 4).T
        t = np.array(node.get('translation', [0, 0, 0]))
        x, y, z, w = node.get('rotation', [0, 0, 0, 1])
        s = np.array(node.get('scale', [1, 1, 1]))
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m = np.eye(4)
        m[:3, :3] = r * s
        m[:3, 3] = t
        return m

    tris = []

    def walk(index, parent):
        node = gltf['nodes'][index]
        world = parent @ matrix(node)
        if 'mesh' in node:
            for prim in gltf['meshes'][node['mesh']]['primitives']:
                if prim.get('mode', 4) != 4:
                    continue
                p = accessor(prim['attributes']['POSITION'])
                p = (np.c_[p, np.ones(len(p))] @ world.T)[:, :3]
                idx = accessor(prim['indices']).astype(np.int64).ravel() if 'indices' in prim else np.arange(len(p))
                tris.append(p[idx].reshape(-1, 3, 3))
        for child in node.get('children', []):
            walk(child, world)

    for root in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))
    t = np.concatenate(tris)
    normal = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    area = np.linalg.norm(normal, axis=1)
    up = (area > 1e-9) & (np.abs(normal[:, 1]) > 0.55 * area)
    return t[up]


class Ground:
    """Raycast vertikal cepat ke segitiga di sekitar lintasan."""

    def __init__(self, tris, xz, reach):
        centroid = tris.mean(1)[:, [0, 2]]
        near = cKDTree(xz).query(centroid, distance_upper_bound=reach)[0] < reach
        t = tris[near]
        self.a, self.b, self.c = t[:, 0], t[:, 1], t[:, 2]
        lo = np.floor(np.minimum.reduce([t[:, 0, [0, 2]], t[:, 1, [0, 2]], t[:, 2, [0, 2]]]) / CELL).astype(np.int64)
        hi = np.floor(np.maximum.reduce([t[:, 0, [0, 2]], t[:, 1, [0, 2]], t[:, 2, [0, 2]]]) / CELL).astype(np.int64)
        span = hi - lo + 1
        count = span[:, 0] * span[:, 1]
        keep = count <= 400
        ids = np.repeat(np.nonzero(keep)[0], count[keep])
        local = np.concatenate([np.arange(c) for c in count[keep]]) if keep.any() else np.zeros(0, np.int64)
        cx = lo[ids, 0] + local % span[ids, 0]
        cz = lo[ids, 1] + local // span[ids, 0]
        keys = cx * 1_000_003 + cz
        order = np.argsort(keys, kind='stable')
        self.keys, self.ids = keys[order], ids[order]
        self.huge = np.nonzero(~keep)[0]

    def heights(self, points):
        """Untuk tiap titik (x, z): array tinggi semua permukaan di bawah/atasnya."""
        keys = np.floor(points[:, 0] / CELL).astype(np.int64) * 1_000_003 + np.floor(points[:, 1] / CELL).astype(np.int64)
        start = np.searchsorted(self.keys, keys, 'left')
        end = np.searchsorted(self.keys, keys, 'right')
        cand = np.unique(np.concatenate([self.ids[s:e] for s, e in zip(start, end)] + [self.huge]))
        if not len(cand):
            return [np.zeros(0)] * len(points)
        a, b, c = self.a[cand], self.b[cand], self.c[cand]
        v0 = c[:, [0, 2]] - a[:, [0, 2]]
        v1 = b[:, [0, 2]] - a[:, [0, 2]]
        d00 = (v0 * v0).sum(1); d01 = (v0 * v1).sum(1); d11 = (v1 * v1).sum(1)
        den = d00 * d11 - d01 * d01
        v2 = points[:, None, :] - a[None, :, [0, 2]]
        d02 = (v2 * v0[None]).sum(2); d12 = (v2 * v1[None]).sum(2)
        with np.errstate(divide='ignore', invalid='ignore'):
            u = (d11 * d02 - d01 * d12) / den
            v = (d00 * d12 - d01 * d02) / den
        inside = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & np.isfinite(u)
        y = a[None, :, 1] + u * (c[None, :, 1] - a[None, :, 1]) + v * (b[None, :, 1] - a[None, :, 1])
        return [y[k][inside[k]] for k in range(len(points))]


def frame(xz):
    t = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    return t, np.column_stack([-t[:, 1], t[:, 0]])


def straight_runs(xz, min_length=70.0, max_curve=1 / 450):
    """Potongan lintasan yang lurus (lengkung skala ~30 m kecil) sepanjang >= min_length: daftar indeks berurutan."""
    n = len(xz)
    smooth = ndimage.gaussian_filter1d(xz, 15, axis=0, mode='wrap')
    heading = np.unwrap(np.arctan2(np.gradient(smooth[:, 1]), np.gradient(smooth[:, 0])))
    flat = np.abs(np.gradient(heading)) / 2.0 < max_curve
    if flat.all():
        return [np.arange(n)]
    start = int(np.argmin(flat))
    runs, current = [], []
    for step in range(n):
        k = (start + step) % n
        if flat[k]:
            current.append(k)
        elif current:
            runs.append(np.array(current))
            current = []
    if current:
        runs.append(np.array(current))
    return [r for r in runs if len(r) * 2.0 >= min_length]


def straighten(xz, taper=15):
    """Lurusan: titik-titik diganti kurva kuadrat hasil fit (lengkung lebar tetap, goyangan pendek hilang), dengan
    peralihan halus di ujung. Potongan yang ternyata menikung (simpangan fit > MAX_SHIFT) tidak disentuh.
    Hasil: xz baru dan pergeseran melintang (+ = kanan)."""
    _, normal = frame(xz)
    shift = np.zeros(len(xz))
    for idx in straight_runs(xz):
        pts = xz[idx]
        centre = pts.mean(0)
        direction = np.linalg.svd(pts - centre)[2][0]
        side = np.array([-direction[1], direction[0]])
        t = (pts - centre) @ direction
        lat = (pts - centre) @ side
        fit = np.polyval(np.polyfit(t, lat, 2), t)
        if np.abs(fit - lat).max() > 1.0:
            # Bukan lengkung sederhana (ada belokan landai sungguhan): buang hanya goyangan pendek (< ~100 m).
            fit = ndimage.gaussian_filter1d(lat, 20, mode='nearest')
        delta = fit - lat
        if np.abs(delta).max() < 0.15:
            continue
        delta = np.clip(delta, -MAX_SHIFT, MAX_SHIFT)
        k = np.arange(len(idx))
        weight = np.clip(np.minimum(k, len(idx) - 1 - k) / taper, 0, 1)
        weight = 0.5 - 0.5 * np.cos(np.pi * weight)
        # Pergeseran di bidang lurusan -> pergeseran melintang terhadap normal tiap titik.
        move = side[None, :] * (delta * weight)[:, None]
        shift[idx] = (move * normal[idx]).sum(1)
    return xz + normal * shift[:, None], shift


def wiggle_report(xz):
    smooth = ndimage.gaussian_filter1d(xz, 15, axis=0, mode='wrap')
    heading = np.unwrap(np.arctan2(np.gradient(smooth[:, 1]), np.gradient(smooth[:, 0])))
    flat = np.abs(np.gradient(heading)) / 2.0 < 1 / 450
    wig = []
    n = len(xz)
    k = 0
    while k < n:
        if not flat[k]:
            k += 1
            continue
        j = k
        while j < n and flat[j]:
            j += 1
        if (j - k) * 2 >= 70:
            p = xz[k:j]
            c = p.mean(0)
            d = np.linalg.svd(p - c)[2][0]
            t = (p - c) @ d
            lat = (p - c) @ np.array([-d[1], d[0]])
            wig.append(np.abs(lat - np.polyval(np.polyfit(t, lat, 2), t)).max())
        k = j
    return (np.median(wig) if wig else 0.0), (max(wig) if wig else 0.0)


def resample_row(lateral, values, at):
    return np.interp(at, lateral, values)


def refine(track_id):
    path = ROOT / f'{track_id}.json'
    raw = path.read_text(encoding='utf-8')
    data = json.loads(raw)
    xz = np.column_stack([data['x'], data['z']])
    n = len(xz)
    old_lat = np.array(data['lateral'], float)
    old_h = np.array(data['heights'], float).reshape(n, len(old_lat)) / 100
    centre = np.array(data['y'], float)
    before = wiggle_report(xz)

    new_xz, shift = straighten(xz)
    after = wiggle_report(new_xz)

    left = np.array(data['roadLeft'], float) + shift
    right = np.array(data['roadRight'], float) - shift
    wall_left = np.array(data['wallLeft'], float) + shift
    wall_right = np.array(data['wallRight'], float) - shift
    left, right = np.maximum(left, 3.5), np.maximum(right, 3.5)
    wall_left, wall_right = np.maximum(wall_left, left + 1.5), np.maximum(wall_right, right + 1.5)

    tris = load_triangles(ROOT / f'{track_id}.glb')
    ground = Ground(tris, new_xz, 34.0)
    _, normal = frame(new_xz)
    mid = int(np.argmin(np.abs(LATERAL)))
    heights = np.zeros((n, len(LATERAL)))
    new_centre = np.zeros(n)
    sunk = 0
    checked = 0
    for i in range(n):
        # Tinggi lama (fisika sebelumnya) pada posisi dunia yang sama: offset lama = offset baru + shift.
        old_row = centre[i] + old_h[i]
        expect = resample_row(old_lat, old_row, LATERAL + shift[i])
        points = new_xz[i] + normal[i] * LATERAL[:, None]
        hits = ground.heights(points)
        row = np.array(expect)
        ys = hits[mid]
        if len(ys) and np.min(np.abs(ys - expect[mid])) < 0.6:
            row[mid] = ys[np.argmin(np.abs(ys - expect[mid]))]
        limit_left = wall_left[i] + 1.0
        limit_right = wall_right[i] + 1.0
        for direction in (-1, 1):
            prev = row[mid]
            col = mid + direction
            while 0 <= col < len(LATERAL):
                off = LATERAL[col]
                inside = -limit_left <= off <= limit_right
                ys = hits[col]
                if inside and len(ys):
                    pick = ys[np.argmin(np.abs(ys - prev))]
                    if abs(pick - prev) <= STEP_LIMIT:
                        prev = pick
                    if -wall_left[i] < off < wall_right[i]:
                        checked += 1
                        sunk += pick - expect[col] > 0.08 and abs(pick - prev) < 1e-9
                row[col] = prev
                col += direction
        new_centre[i] = row[mid]
        heights[i] = row - row[mid]
    new_centre = ndimage.uniform_filter1d(new_centre, 3, mode='wrap')
    heights = ndimage.uniform_filter1d(heights, 3, axis=0, mode='wrap')

    data['x'] = np.round(new_xz[:, 0], 2).tolist()
    data['z'] = np.round(new_xz[:, 1], 2).tolist()
    data['y'] = np.round(new_centre, 2).tolist()
    data['roadLeft'] = np.round(left, 1).tolist()
    data['roadRight'] = np.round(right, 1).tolist()
    data['wallLeft'] = np.round(wall_left, 1).tolist()
    data['wallRight'] = np.round(wall_right, 1).tolist()
    data['lateral'] = LATERAL.tolist()
    data['heights'] = np.round(heights * 100).astype(int).reshape(-1).tolist()
    if data.get('grid'):
        seg = np.linalg.norm(np.diff(np.vstack([new_xz, new_xz[:1]]), axis=0), axis=1)
        s = np.concatenate([[0], np.cumsum(seg)])
        length = s[-1]
        for box in data['grid']:
            k = int(np.argmin(np.abs(s[:-1] - (length + box['s']))))
            box['lane'] = round(box['lane'] - float(shift[k]), 2)
    path.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8', newline='')
    print(f'{track_id}: goyangan lurusan median {before[0]:.2f}->{after[0]:.2f} m, maks {before[1]:.2f}->{after[1]:.2f} m; '
          f'geser maks {np.abs(shift).max():.2f} m; tepi lebih tinggi dari fisika lama (>8 cm) {sunk / max(checked, 1):.1%} sampel')


if __name__ == '__main__':
    ids = [int(a) for a in sys.argv[1:]] or list(range(1, 11))
    for track_id in ids:
        refine(track_id)
