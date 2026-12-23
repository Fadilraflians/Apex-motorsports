"""Buat versi duduk dari model driver (public/models/race-driver.glb -> race-driver-seated.glb).

Model aslinya berdiri (pose A) tanpa skeleton, tetapi tiap bagian tubuh adalah mesh terpisah (lengan atas,
lengan bawah, sarung tangan, paha, betis, kaki, badan, kepala). Tiap bagian diputar sebagai tulang kaku
dari sendi asal ke sendi tujuan: paha ke depan, betis turun ke pedal, badan sedikit rebah, tangan
memegang setir di posisi jam 9 dan 3. Koordinat dunia dipanggang ke mesh, transform node dibuat identitas.

Satuan model mentah: tinggi berdiri ~4.34, depan = +z, atas = +y.
Menulis juga public/models/race-driver-seated.json: titik pinggul, puncak helm, dan genggaman setir.
"""
import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'public/models/race-driver.glb'
DST = ROOT / 'public/models/race-driver-seated.glb'
META = ROOT / 'public/models/race-driver-seated.json'


def read_glb(path):
    data = path.read_bytes()
    json_len = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + json_len])
    off = 20 + json_len
    bin_len = struct.unpack('<I', data[off:off + 4])[0]
    binary = bytearray(data[off + 8:off + 8 + bin_len])
    return doc, binary


def write_glb(path, doc, binary):
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    binary = bytes(binary) + b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    out = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js
    out += struct.pack('<II', len(binary), 0x004E4942) + binary
    path.write_bytes(out)


def accessor_view(doc, binary, index):
    acc = doc['accessors'][index]
    view = doc['bufferViews'][acc['bufferView']]
    assert acc['componentType'] == 5126 and acc['type'] == 'VEC3'
    stride = view.get('byteStride', 12)
    start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    return acc, start, stride


def get_vec3(doc, binary, index):
    acc, start, stride = accessor_view(doc, binary, index)
    n = acc['count']
    raw = np.frombuffer(bytes(binary[start:start + stride * (n - 1) + 12]), np.uint8)
    out = np.empty((n, 3), np.float32)
    for i in range(n):
        out[i] = np.frombuffer(raw[i * stride:i * stride + 12].tobytes(), np.float32)
    return out.astype(float)


def set_vec3(doc, binary, index, values):
    acc, start, stride = accessor_view(doc, binary, index)
    vals = values.astype(np.float32)
    for i, v in enumerate(vals):
        binary[start + i * stride:start + i * stride + 12] = v.tobytes()
    acc['min'] = vals.min(0).tolist()
    acc['max'] = vals.max(0).tolist()


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], float).reshape(4, 4).T
    m = np.eye(4)
    if 'scale' in node:
        m = np.diag(list(node['scale']) + [1]) @ m
    if 'rotation' in node:
        x, y, z, w = node['rotation']
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        rm = np.eye(4); rm[:3, :3] = r
        m = rm @ m
    if 'translation' in node:
        t = np.eye(4); t[:3, 3] = node['translation']
        m = t @ m
    return m


def rot_x(deg):
    a = np.radians(deg)
    return np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])


def rot_between(a, b):
    """Rotasi minimal yang memetakan arah a ke arah b."""
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3) if c > 0 else rot_x(180)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k * (1 / (1 + c))


def two_bone(root, target, l1, l2, pole):
    """Posisi siku/lutut untuk rantai dua tulang dari root ke target, menekuk ke arah pole."""
    d = target - root
    dist = np.clip(np.linalg.norm(d), 1e-6, l1 + l2 - 1e-4)
    d = d / np.linalg.norm(d)
    target = root + d * dist
    a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = np.sqrt(max(l1 * l1 - a * a, 0))
    side = pole - np.dot(pole, d) * d
    side /= np.linalg.norm(side)
    return root + d * a + side * h, target


# ---------- sendi pose berdiri (dari ukuran tiap bagian) ----------
REST = {
    'pelvis': np.array([0.0, -0.15, 0.20]),
    'hip': np.array([0.22, -0.15, 0.20]),
    'knee': np.array([0.24, -1.05, 0.14]),
    'ankle': np.array([0.30, -1.95, 0.10]),
    'neck': np.array([0.0, 1.45, 0.20]),
    'shoulder': np.array([0.50, 1.22, 0.16]),
    'elbow': np.array([0.76, 0.54, 0.16]),
    'wrist': np.array([0.86, 0.28, 0.22]),
    'hand_end': np.array([0.97, -0.22, 0.26]),
}

RECLINE = -24.0      # badan rebah ke belakang (derajat; negatif = kepala ke -z)
HEAD_TILT = 16.0     # kepala menunduk kembali agar memandang ke depan
THIGH_DIR = np.array([0.0, 0.16, 1.0])
SHIN_DIR = np.array([0.0, -0.42, 1.0])
STEER_FWD = 1.30     # jarak setir di depan pinggul (satuan model)
STEER_UP = 1.05      # tinggi setir di atas pinggul
STEER_RADIUS = 0.40  # jari-jari pegangan setir (posisi jam 9 dan 3)


def classify(name, mesh_min, mesh_max):
    """Jenis bagian tubuh dari nama material + posisi."""
    y0, y1 = mesh_min[1], mesh_max[1]
    cx = (mesh_min[0] + mesh_max[0]) / 2
    side = 1.0 if cx > 0 else -1.0
    if any(k in name.lower() for k in ('face', 'helemt', 'helmet')):
        return 'head', 0
    if 'Gloves' in name:
        return 'hand', side
    if name == 'RT_HANS':
        return 'torso', 0
    if 'Suit' in name:
        if abs(cx) > 0.5 and y1 < 0.8:
            return 'forearm', side
        if abs(cx) > 0.45 and y1 > 1.0 and y0 > 0.3:
            return 'upperarm', side
        if y1 < -1.7:
            return 'foot', side
        if y1 < -0.7:
            return 'shin', side
        if y1 < 0.0 and abs(cx) > 0.1:
            return 'thigh', side
        if y0 < -0.2:
            return 'pelvis', 0
        return 'torso', 0
    return 'torso', 0


def mirror(p, side):
    return np.array([p[0] * side, p[1], p[2]])


def build_pose():
    pose = {}
    pelvis = REST['pelvis']
    r_torso = rot_x(RECLINE)
    up = lambda p: pelvis + r_torso @ (p - pelvis)
    neck_new = up(REST['neck'])
    r_head = rot_x(HEAD_TILT) @ r_torso
    pose['torso'] = (r_torso, pelvis, pelvis)
    pose['pelvis'] = (rot_x(RECLINE / 2), pelvis, pelvis)
    pose['head'] = (r_head, REST['neck'], neck_new)
    steer_centre = pelvis + np.array([0.0, STEER_UP, STEER_FWD])
    grips = {}
    joints = {}
    for side in (1.0, -1.0):
        hip, knee, ankle = (mirror(REST[k], side) for k in ('hip', 'knee', 'ankle'))
        r_thigh = rot_between(knee - hip, THIGH_DIR)
        knee_new = hip + r_thigh @ (knee - hip)
        r_shin = rot_between(ankle - knee, SHIN_DIR)
        ankle_new = knee_new + r_shin @ (ankle - knee)
        pose[('thigh', side)] = (r_thigh, hip, hip)
        pose[('shin', side)] = (r_shin, knee, knee_new)
        pose[('foot', side)] = (rot_x(-25) @ r_shin, ankle, ankle_new)

        sh, el, wr, he = (mirror(REST[k], side) for k in ('shoulder', 'elbow', 'wrist', 'hand_end'))
        sh_new = up(sh)
        grip = steer_centre + np.array([side * STEER_RADIUS, 0.0, 0.0])
        hand_len = np.linalg.norm(he - wr)
        # pergelangan sedikit di depan-luar genggaman, telapak menghadap setir
        wrist_target = grip + np.array([side * 0.10, -0.05, -hand_len * 0.55])
        l1 = np.linalg.norm(el - sh)
        l2 = np.linalg.norm(wr - el)
        el_new, wr_new = two_bone(sh_new, wrist_target, l1, l2, pole=np.array([side * 1.0, -1.2, 0.0]))
        pose[('upperarm', side)] = (rot_between(el - sh, el_new - sh_new), sh, sh_new)
        pose[('forearm', side)] = (rot_between(wr - el, wr_new - el_new), el, el_new)
        hand_dir = (grip + np.array([0.0, 0.10, 0.12])) - wr_new
        r_hand = rot_between(he - wr, hand_dir)
        pose[('hand', side)] = (r_hand, wr, wr_new)
        grips[side] = grip
        # sendi setelah pose, untuk IK lengan di runtime (lib/driver-model.ts): titik genggam = tengah kepalan
        he_new = wr_new + r_hand @ (he - wr)
        joints['right' if side > 0 else 'left'] = {
            'shoulder': sh_new, 'elbow': el_new, 'wrist': wr_new, 'grip': wr_new + (he_new - wr_new) * 0.55}
    return pose, steer_centre, grips, joints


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

    pose, steer_centre, grips, joints = build_pose()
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
            if kind == 'hand':
                # titik genggam = tengah kepalan: verteks sarung tangan di 35% ujung terjauh dari pergelangan
                j = joints['right' if side > 0 else 'left']
                axis = j['grip'] - j['wrist']
                axis /= np.linalg.norm(axis)
                t = (p2 - j['wrist']) @ axis
                j['grip'] = p2[t > t.max() - 0.35 * (t.max() - t.min())].mean(0)
            print(f'{name:22} -> {key}')
    # transform dipanggang: semua node jadi identitas
    for n in nodes:
        for k in ('matrix', 'translation', 'rotation', 'scale'):
            n.pop(k, None)
    write_glb(DST, doc, binary)
    pts = np.concatenate(all_pts)
    meta = {
        'standingHeight': 4.34,
        'hip': REST['pelvis'].round(4).tolist(),
        'headTop': float(pts[:, 1].max()),
        'headTopZ': float(pts[pts[:, 1] > pts[:, 1].max() - 0.3, 2].mean()),
        'steer': steer_centre.round(4).tolist(),
        'bounds': [pts.min(0).round(4).tolist(), pts.max(0).round(4).tolist()],
        'arms': {side: {k: v.round(4).tolist() for k, v in j.items()} for side, j in joints.items()},
    }
    META.write_text(json.dumps(meta, indent=1))
    print(meta)


if __name__ == '__main__':
    main()
