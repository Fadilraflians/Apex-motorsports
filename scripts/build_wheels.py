"""Mencari keempat roda di tiap model mobil (tiap model adalah satu mesh gabungan).

Hasil: public/models/wheels.json, dipakai lib/race/wheels.ts untuk memisahkan roda agar bisa berputar.
Per roda: pusat (c), jari-jari (r), batas samping (x), dan nomor primitif yang ikut berputar (parts).
Bagian yang tidak seimbang terhadap poros (kaliper, badge kaliper, bodi) sengaja dibiarkan diam.

Pakai: python scripts/build_wheels.py     (numpy + scipy)
"""
import glob
import json
import os
import re
import struct

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

ROOT = os.path.join(os.path.dirname(__file__), '..', 'public')
TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
SIZES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
TYRE = re.compile(r'wheel(?!_png)|tyre|tire_(sides|tread)|_tires$', re.I)
SPINS = re.compile(r'wheel(?!_png)|tyre|tire_(sides|tread)|_tires$|rim_|rims|_rim', re.I)
# Model yang nama materialnya tidak menyebut ban: cukup sebut materialnya, rodanya dicari dari bentuk bulat.
# Kunci dicocokkan berurutan dengan nama berkas: yang lebih khusus ditaruh lebih dulu ('aston_martin_lmp1' sebelum 'aston').
UNNAMED = {'458_spider': 'phong15SG', 'bolide': 'misc1', 'aston_martin_lmp1': 'tire', 'terzo_millennio': 'Tire', 'gt_vision': 'Material', 'aston': 'Body_Baked', 'mcl35m': 'tread_png', 'sf23': 'Body_PBR', 'alpine_a424': 'mat_63.001'}


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], float).reshape(4, 4).T
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]) * np.array(node.get('scale', [1, 1, 1]))
    m[:3, 3] = node.get('translation', [0, 0, 0])
    return m


def read_model(path):
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    binary = data[28 + size:]
    assert len(gltf['meshes']) == 1, path

    def accessor(index):
        a = gltf['accessors'][index]
        view = gltf['bufferViews'][a['bufferView']]
        kind = np.dtype(TYPES[a['componentType']])
        width = kind.itemsize * SIZES[a['type']]
        raw = np.frombuffer(binary, np.uint8, offset=view.get('byteOffset', 0) + a.get('byteOffset', 0))
        raw = np.lib.stride_tricks.as_strided(raw, (a['count'], width), (view.get('byteStride', width), 1))
        values = np.ascontiguousarray(raw).view(kind).reshape(a['count'], -1)
        return values / float(np.iinfo(kind).max) if a.get('normalized') else values

    matrix = node_matrix(next(n for n in gltf['nodes'] if 'mesh' in n))
    parts = []
    for primitive in gltf['meshes'][0]['primitives']:
        v = accessor(primitive['attributes']['POSITION']).astype(float) @ matrix[:3, :3].T + matrix[:3, 3]
        name = gltf['materials'][primitive['material']].get('name', '') if 'material' in primitive else ''
        parts.append((name, v, accessor(primitive['indices']).reshape(-1, 3).astype(int)))
    return parts


def pieces(v, tri, unit):
    """Potongan mesh yang tersambung (titik berhimpit dianggap satu)."""
    welded, inverse = np.unique((v / unit * 4000).round().astype(int), axis=0, return_inverse=True)
    t = inverse.ravel()[tri]
    links = coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), shape=(len(welded),) * 2)
    return connected_components(links, False)[1][t[:, 0]]


def wheels_of(path):
    parts = read_model(path)
    points = np.vstack([v for _, v, _ in parts])
    low, high = points.min(0), points.max(0)
    unit = max(high[0] - low[0], high[2] - low[2]) / 4  # sisi terpanjang mobil = 4 satuan
    middle = (low + high) / 2
    special = next((p for key, p in UNNAMED.items() if key in os.path.basename(path)), None)
    clouds = []
    for name, v, tri in parts:
        if not (special in name if special else TYRE.search(name)):
            continue
        if special:
            label = pieces(v, tri, unit)
            clouds += [v[tri[label == k].ravel()] for k in np.unique(label)]
        else:
            clouds.append(v)
    wheels = []
    for front in (1, -1):
        for side in (1, -1):
            best = None
            for cloud in clouds:
                p = (cloud - middle) / unit
                q = cloud[(p[:, 0] * side > 0.35) & (p[:, 2] * front > 0.6) & (cloud[:, 1] - low[1] < 0.75 * unit)]
                if len(q) < 30 or (special and len(q) < len(cloud)):
                    continue
                a, b = q.min(0), q.max(0)
                ry, rz = (b - a)[1:] / 2
                if abs(ry - rz) < 0.012 * unit and 0.2 * unit < ry < 0.36 * unit and (best is None or ry > best[1]):
                    best = ((a + b) / 2, ry, a[0], b[0])
            assert best, f'roda tidak ketemu: {path} depan={front} sisi={side}'
            center, radius, x0, x1 = best
            spinning = []
            for index, (name, v, tri) in enumerate(parts):
                inside = (np.hypot(v[:, 1] - center[1], v[:, 2] - center[2]) < radius * 1.01) & \
                    (v[:, 0] > x0 - 0.02 * unit) & (v[:, 0] < x1 + 0.02 * unit)
                chosen = inside[tri].all(1)
                if not chosen.any():
                    continue
                p = v[tri[chosen]]
                area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) + 1e-12 * unit * unit
                balance = np.average(p.mean(1), axis=0, weights=area) - center
                if SPINS.search(name) or np.hypot(*balance[1:]) < 0.12 * radius:
                    spinning.append(index)
            wheels.append({
                'c': [round(float(n), 7) for n in center], 'r': round(float(radius * 1.01), 7),
                'x': [round(float(x0 - 0.02 * unit), 7), round(float(x1 + 0.02 * unit), 7)], 'parts': spinning,
            })
    return wheels


if __name__ == '__main__':
    result = {}
    for model in sorted(glob.glob(os.path.join(ROOT, 'cars', '*.glb'))):
        result[os.path.basename(model)] = wheels_of(model)
        print(os.path.basename(model), [(w['r'], len(w['parts'])) for w in result[os.path.basename(model)]])
    with open(os.path.join(ROOT, 'models', 'wheels.json'), 'w', encoding='utf-8') as out:
        json.dump(result, out, separators=(',', ':'))
