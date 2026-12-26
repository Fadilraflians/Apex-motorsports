"""Cocokkan batas dinding data lintasan dengan dinding yang benar-benar terlihat di model game.

Dari garis tengah tiap 2 m ditarik sinar menyamping (0,5 dan 0,9 m di atas permukaan) ke segitiga tegak di
public/tracks/3d/{id}.glb. Bila dinding model lebih dekat dari wallLeft/wallRight, batasnya diturunkan, sehingga
mobil yang melebar menabrak dinding itu, bukan menembusnya. Lebar jalan ikut dibatasi (garis balap tidak
menyerempet sudut tembok). Garis tengah tidak pernah diubah, dan batas tidak pernah dilonggarkan.

Pakai: python scripts/clamp_walls.py [id ...] [--cek]     (butuh numpy, scipy)
       Jalankan setelah build_track_models.py dan refine_track_courses.py."""
import json
import re
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent / 'public' / 'tracks' / '3d'
REACH = 24.0
STEP = 0.5
CAR = 1.2       # sisa ruang dari tepi jalan ke dinding
TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
SOFT = re.compile('tree|grass|bush|foliage|crowd|shadow|people|flag|smoke|leaf|spect', re.I)
# kubus nomor grid Shanghai (disembunyikan game), ranting pohon Marina Bay
IGNORE = {5: {'wall8'}, 8: {'11001Mtl_13'}}


def load(path):
    """(segitiga, material) dari GLB, koordinat dunia."""
    data = path.read_bytes()
    size = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    base = 28 + size

    def accessor(k):
        a = gltf['accessors'][k]
        view = gltf['bufferViews'][a['bufferView']]
        kind = TYPES[a['componentType']]
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        item = np.dtype(kind).itemsize
        stride = view.get('byteStride', 0) or item * width
        start = base + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        raw = np.frombuffer(data, np.uint8, stride * (a['count'] - 1) + item * width, start)
        rows = np.lib.stride_tricks.as_strided(raw, (a['count'], item * width), (stride, 1)).copy()
        out = rows.view(kind).astype(np.float64)
        if a.get('normalized'):
            out /= {np.int8: 127, np.uint8: 255, np.int16: 32767, np.uint16: 65535}[kind]
        return out

    def matrix(node):
        if 'matrix' in node:
            return np.array(node['matrix']).reshape(4, 4).T
        x, y, z, w = node.get('rotation', [0, 0, 0, 1])
        m = np.eye(4)
        m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                              [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                              [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * node.get('scale', [1, 1, 1])
        m[:3, 3] = node.get('translation', [0, 0, 0])
        return m

    tris, mats = [], []

    def walk(index, parent):
        node = gltf['nodes'][index]
        world = parent @ matrix(node)
        for prim in gltf['meshes'][node['mesh']]['primitives'] if 'mesh' in node else ():
            if prim.get('mode', 4) != 4:
                continue
            p = accessor(prim['attributes']['POSITION']) @ world[:3, :3].T + world[:3, 3]
            idx = accessor(prim['indices']).astype(np.int64).ravel() if 'indices' in prim else np.arange(len(p))
            tris.append(p[idx].reshape(-1, 3, 3).astype(np.float32))
            mats.append(np.full(len(idx) // 3, prim.get('material', 0), np.int32))
        for child in node.get('children', []):
            walk(child, world)

    for root in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))
    return np.concatenate(tris), np.concatenate(mats), gltf['materials']


def cross_level(tris, height, low, high):
    """Potong segitiga tegak dengan bidang datar setinggi jalan setempat + low..high: ruas garis di XZ."""
    out = []
    for level in (low, high):
        d = tris[:, :, 1] - (height + level)[:, None]
        for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
            # titik i sendirian di satu sisi bidang
            alone = (d[:, i] * d[:, j] < 0) & (d[:, i] * d[:, k] <= 0)
            t, e = tris[alone], d[alone]
            if not len(t):
                continue
            a = (e[:, i] / (e[:, i] - e[:, j]))[:, None]
            b = (e[:, i] / (e[:, i] - e[:, k]))[:, None]
            p = t[:, i] + (t[:, j] - t[:, i]) * a
            q = t[:, i] + (t[:, k] - t[:, i]) * b
            out.append((np.stack([p[:, [0, 2]], q[:, [0, 2]]], 1), np.nonzero(alone)[0]))
    return np.concatenate([o[0] for o in out]), np.concatenate([o[1] for o in out])


def measure(track_id, data):
    xz = np.column_stack([data['x'], data['z']])
    n = len(xz)
    centre = np.array(data['y'], float)
    lateral = np.array(data['lateral'], float)
    profile = np.array(data['heights'], float).reshape(n, -1) / 100
    tangent = np.roll(xz, -2, 0) - np.roll(xz, 2, 0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.column_stack([-tangent[:, 1], tangent[:, 0]])
    tris, mats, materials = load(ROOT / f'{track_id}.glb')
    skip = [k for k, m in enumerate(materials)
            if SOFT.search(m.get('name') or '') or m.get('name') in IGNORE.get(track_id, ())
            # benda tak terlihat (alpha 0)
            or (m.get('alphaMode') in ('BLEND', 'MASK') and m.get('pbrMetallicRoughness', {}).get('baseColorFactor', [1] * 4)[3] < 0.05)]
    line = cKDTree(xz)
    keep = ~np.isin(mats, skip)
    tris, mats = tris[keep], mats[keep]
    size = np.ptp(tris[:, :, [0, 2]], axis=1).max(1)
    dist, near = line.query(tris.mean(1)[:, [0, 2]], distance_upper_bound=REACH + 60)
    keep = dist < REACH + size
    tris, mats, near = tris[keep], mats[keep], near[keep]
    face = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    keep = np.abs(face[:, 1]) < 0.5 * np.maximum(np.linalg.norm(face, axis=1), 1e-12)
    tris, mats, near = tris[keep], mats[keep], near[keep]
    # tinggi permukaan di kaki dinding = profil melintang titik terdekat
    side = ((tris.mean(1)[:, [0, 2]] - xz[near]) * normal[near]).sum(1)
    col = np.clip(np.round((side - lateral[0]) / (lateral[1] - lateral[0])).astype(int), 0, len(lateral) - 1)
    ground = centre[near] + profile[near, col]
    segments, owner = cross_level(tris, ground, 0.5, 0.9)
    # sel 4 m: ruas -> titik lintasan yang sinarnya mungkin kena
    middle, half = segments.mean(1), np.linalg.norm(segments[:, 1] - segments[:, 0], axis=1) / 2
    left, right = np.full(n, np.inf), np.full(n, np.inf)
    who = {0: np.full(n, -1), 1: np.full(n, -1)}
    for start in range(0, len(segments), 4000):
        part = slice(start, start + 4000)
        for s, stations in enumerate(line.query_ball_point(middle[part], REACH + half[part])):
            if not stations:
                continue
            k = np.array(stations)
            p, q = segments[start + s]
            v = q - p
            # xz + normal*l = p + v*u
            det = normal[k, 0] * v[1] - normal[k, 1] * v[0]
            ok = np.abs(det) > 1e-6
            k, det = k[ok], det[ok]
            w = p - xz[k]
            l = (w[:, 0] * v[1] - w[:, 1] * v[0]) / det
            u = (w[:, 0] * normal[k, 1] - w[:, 1] * normal[k, 0]) / det
            hit = (u >= -0.02) & (u <= 1.02) & (np.abs(l) < REACH)
            m = mats[owner[start + s]]
            for which, sign, best in ((0, -1, left), (1, 1, right)):
                pick = hit & (l * sign > 0.3)
                kk, d = k[pick], np.abs(l[pick])
                closer = d < best[kk]
                best[kk[closer]] = d[closer]
                who[which][kk[closer]] = m
    names = [m.get('name', '') for m in materials]
    return (left, right), who, names


def clamp(track_id, write=True):
    path = ROOT / f'{track_id}.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    hits, who, names = measure(track_id, data)
    n = len(data['x'])
    for w, (hit, side) in enumerate(zip(hits, ('Left', 'Right'))):
        wall, road = np.array(data['wall' + side], float), np.array(data['road' + side], float)
        # dinding sungguhan menerus: ada tetangga (dalam 6 m) yang kena pada jarak serupa; tiang tunggal diabaikan
        support = np.zeros(n, int)
        far = np.where(np.isfinite(hit), hit, 1e6)
        for o in (-3, -2, -1, 1, 2, 3):
            support += np.abs(np.roll(far, o) - far) < 1.0
        solid = np.where(np.isfinite(hit) & (support >= 2), hit, np.inf)
        new = np.minimum(wall, np.maximum(solid - 0.1, 3.2))
        new_road = np.maximum(np.minimum(road, new - CAR), 2.6)
        moved = np.nonzero(wall - new > 1.0)[0]
        runs = np.split(moved, np.nonzero(np.diff(moved) > 3)[0] + 1) if len(moved) else []
        print(f'{track_id:2} {side:5} dinding diturunkan >1 m di {len(moved) / n:5.1%} titik, jalan dipersempit di {np.mean(road - new_road > 0.1):5.1%}',
              [(int(r[0]) * 2, len(r) * 2, round(float((wall - new)[r].max()), 1), names[who[w][r[0]]]) for r in runs if len(r) > 2][:9])
        data['wall' + side] = np.round(new, 1).tolist()
        data['road' + side] = np.round(new_road, 1).tolist()
    if write:
        path.write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8', newline='')


if __name__ == '__main__':
    for track in [int(a) for a in sys.argv[1:] if a.isdigit()] or range(1, 11):
        clamp(track, '--cek' not in sys.argv)
