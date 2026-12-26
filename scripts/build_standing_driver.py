"""Buat versi berdiri santai dari model driver (public/models/race-driver.glb -> race-driver-standing.glb).

Model aslinya berpose A (lengan terentang miring ke samping). Untuk halaman Pilih Driver, lengan diturunkan
ke sisi badan dengan siku sedikit menekuk dan tangan di samping paha; kaki, badan, dan kepala tetap tegak.
Caranya sama dengan scripts/build_seated_driver.py: tiap bagian tubuh diputar sebagai tulang kaku.

Menulis juga public/models/race-driver-standing.json: tinggi, telapak kaki, dan matriks `seatedToStanding`
untuk memindahkan benda yang dibuat dalam koordinat kepala model duduk (kuncir rambut) ke kepala model berdiri.
"""
import json
from pathlib import Path

import numpy as np

from build_seated_driver import (
    HEAD_TILT, RECLINE, REST, classify, get_vec3, mirror, node_matrix, read_glb, rot_between, rot_x, set_vec3,
    write_glb,
)

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'public/models/race-driver.glb'
DST = ROOT / 'public/models/race-driver-standing.glb'
META = ROOT / 'public/models/race-driver-standing.json'

# Arah tulang pose santai (x keluar badan per sisi, y atas, z depan).
UPPER_DIR = np.array([0.20, -1.0, -0.02])   # lengan atas turun, sedikit menjauh dari badan
LOWER_DIR = np.array([0.10, -1.0, 0.22])    # siku menekuk sedikit, lengan bawah condong ke depan
HAND_DIR = np.array([0.04, -1.0, 0.10])     # tangan lurus mengikuti lengan bawah



def build_pose():
    pose = {}
    pelvis = REST['pelvis']
    ident = np.eye(3)
    pose['torso'] = (ident, pelvis, pelvis)
    pose['pelvis'] = (ident, pelvis, pelvis)
    pose['head'] = (ident, REST['neck'], REST['neck'])
    for side in (1.0, -1.0):
        for part, joint in (('thigh', 'hip'), ('shin', 'knee'), ('foot', 'ankle')):
            p = mirror(REST[joint], side)
            pose[(part, side)] = (ident, p, p)
        sh, el, wr, he = (mirror(REST[k], side) for k in ('shoulder', 'elbow', 'wrist', 'hand_end'))
        r_upper = rot_between(el - sh, mirror(UPPER_DIR, side))
        el_new = sh + r_upper @ (el - sh)
        r_lower = rot_between(wr - el, mirror(LOWER_DIR, side))
        wr_new = el_new + r_lower @ (wr - el)
        r_hand = rot_between(he - wr, mirror(HAND_DIR, side))
        pose[('upperarm', side)] = (r_upper, sh, sh)
        pose[('forearm', side)] = (r_lower, el, el_new)
        pose[('hand', side)] = (r_hand, wr, wr_new)
    return pose


def seated_to_standing():
    """Kepala model duduk = rotasi r_head di sekitar leher yang dipindah. Balikkan ke kepala tegak."""
    pelvis = REST['pelvis']
    r_torso = rot_x(RECLINE)
    neck_new = pelvis + r_torso @ (REST['neck'] - pelvis)
    r_head = rot_x(HEAD_TILT) @ r_torso
    inv = r_head.T
    m = np.eye(4)
    m[:3, :3] = inv
    m[:3, 3] = REST['neck'] - inv @ neck_new
    return m


def main():
    doc, binary = read_glb(SRC)
    nodes = doc['nodes']
    parents = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parents[c] = i

    def world(i):
        m = node_matrix(nodes[i])
        while i in parents:
            i = parents[i]
            m = node_matrix(nodes[i]) @ m
        return m

    pose = build_pose()
    seen = set()
    all_pts = []
    for i, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        w = world(i)
        for prim in doc['meshes'][n['mesh']]['primitives']:
            pi = prim['attributes']['POSITION']
            assert pi not in seen, 'akses posisi dipakai bersama'
            seen.add(pi)
            p = get_vec3(doc, binary, pi) @ w[:3, :3].T + w[:3, 3]
            name = doc['materials'][prim['material']].get('name', '') if 'material' in prim else ''
            kind, side = classify(name, p.min(0), p.max(0))
            key = kind if kind in ('head', 'torso', 'pelvis') else (kind, side)
            r, pivot, new_pivot = pose[key]
            p2 = (p - pivot) @ r.T + new_pivot
            set_vec3(doc, binary, pi, p2)
            if 'NORMAL' in prim['attributes']:
                ni = prim['attributes']['NORMAL']
                nm = get_vec3(doc, binary, ni) @ np.linalg.pinv(w[:3, :3]).T
                nm = nm @ r.T
                nm /= np.maximum(np.linalg.norm(nm, axis=1, keepdims=True), 1e-9)
                set_vec3(doc, binary, ni, nm)
            all_pts.append(p2)
            print(f'{name:22} -> {key}')
    for n in nodes:
        for k in ('matrix', 'translation', 'rotation', 'scale'):
            n.pop(k, None)
    write_glb(DST, doc, binary)
    pts = np.concatenate(all_pts)
    meta = {
        'bounds': [pts.min(0).round(4).tolist(), pts.max(0).round(4).tolist()],
        'floor': float(pts[:, 1].min()),
        'height': float(pts[:, 1].max() - pts[:, 1].min()),
        # kolom-mayor, langsung untuk THREE.Matrix4.fromArray
        'seatedToStanding': seated_to_standing().T.flatten().round(6).tolist(),
    }
    META.write_text(json.dumps(meta, indent=1))
    print(meta)


if __name__ == '__main__':
    main()
