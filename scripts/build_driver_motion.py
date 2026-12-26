"""Rekaman gerak manusia (motion capture) untuk driver berdiri -> public/models/driver-motion.bin

Sumber: CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), konversi BVH oleh Bruce Hahne
(github.com/una-dinosauria/cmu-mocap). Bebas dipakai untuk riset dan produk komersial.

    python -I scripts/build_driver_motion.py <folder berisi 137_41.bvh dst.>

Yang disimpan tidak bergantung pada bentuk rangka: rotasi tiap bagian badan terhadap pose T, letak pinggul, dan letak
kedua mata kaki dalam satuan panjang kaki. lib/driver-motion.ts memasangnya ke rangka driver (kaki lewat IK, jadi
telapak tetap menapak). Isi berkas: uint32 panjang JSON, JSON, lalu int16 per bingkai (12 rotasi x 3, 3 titik x 3).
"""
import json
import os
import struct
import sys

import numpy as np

# nama: (berkas, mulai, akhir dalam detik, gambar per detik)
CLIPS = {
    # berdiri santai (semuanya tetap di tempat)
    'gagah': ('137_41', 2.8, 16.8, 20),
    'percaya': ('137_41', 26.0, 42.0, 20),
    'anggun': ('137_23', 26.3, 36.3, 20),
    'tenang': ('77_02', 0.3, 7.6, 20),
    'diam': ('82_08', 0.3, 8.3, 20),
    'sabar': ('111_28', 7.8, 15.6, 20),
    # aksi
    'pinggang': ('137_28', 16.9, 23.6, 30),
    'lambai': ('143_25', 0.3, 5.3, 30),
    'regang': ('113_23', 0.3, 7.8, 30),
    'gembira': ('79_69', 0.4, 6.7, 30),
    'tepuk': ('80_43', 0.3, 7.9, 30),
}
PARTS = ['Hips', 'Spine', 'Spine1', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftFoot', 'RightFoot']
AXIS = {'X': 0, 'Y': 1, 'Z': 2}


def turn(axis, degrees):
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    R = np.zeros(a.shape + (3, 3))
    i, j = [(1, 2), (2, 0), (0, 1)][axis]
    R[..., axis, axis] = 1
    R[..., i, i] = R[..., j, j] = c
    R[..., i, j], R[..., j, i] = -s, s
    return R


def load(path):
    """Nama sendi, rotasi dunia, posisi dunia, dan jarak antarbingkai sebuah BVH."""
    head, body = open(path, encoding='latin1').read().split('MOTION')
    names, parent, offset, channels, stack, current, tip = [], [], [], [], [], -1, False
    for line in head.splitlines():
        word = line.split()
        if not word:
            continue
        if word[0] in ('ROOT', 'JOINT'):
            names.append(word[1]); parent.append(current); offset.append([0, 0, 0]); channels.append([])
            stack.append(current); current = len(names) - 1; tip = False
        elif word[0] == 'End':
            stack.append(current); tip = True
        elif word[0] == 'OFFSET' and not tip:
            offset[current] = [float(v) for v in word[1:4]]
        elif word[0] == 'CHANNELS':
            channels[current] = word[2:]
        elif word[0] == '}':
            current = stack.pop(); tip = False
    lines = body.strip().splitlines()
    step = float(lines[1].split()[-1])
    data = np.array([[float(v) for v in line.split()] for line in lines[2:] if line.strip()])
    n, k = len(data), 0
    world, place = np.zeros((n, len(names), 3, 3)), np.zeros((n, len(names), 3))
    for j in range(len(names)):
        R = np.broadcast_to(np.eye(3), (n, 3, 3)).copy()
        p = np.broadcast_to(np.array(offset[j], float), (n, 3)).copy()
        for channel in channels[j]:
            value = data[:, k]
            k += 1
            if channel.endswith('position'):
                p[:, AXIS[channel[0]]] += value
            else:
                R = R @ turn(AXIS[channel[0]], value)
        q = parent[j]
        world[:, j] = R if q < 0 else world[:, q] @ R
        place[:, j] = p if q < 0 else place[:, q] + np.einsum('nij,nj->ni', world[:, q], p)
    return names, world, place, step


def quaternion(R):
    """Matriks (n,3,3) -> kuaternion xyzw yang tandanya bersambung antarbingkai."""
    m = R
    t = np.stack([1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], 1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2],
                  1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2], 1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]], 1)
    k = t.argmax(1)
    q = np.zeros((len(m), 4))
    a, b, c = m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1]
    xy, xz, yz = m[:, 0, 1] + m[:, 1, 0], m[:, 0, 2] + m[:, 2, 0], m[:, 1, 2] + m[:, 2, 1]
    rows = [np.stack([t[:, 0], xy, xz, a], 1), np.stack([xy, t[:, 1], yz, b], 1), np.stack([xz, yz, t[:, 2], c], 1), np.stack([a, b, c, t[:, 3]], 1)]
    for i in range(4):
        q[k == i] = rows[i][k == i]
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    flip = np.cumprod(np.where((q[1:] * q[:-1]).sum(1) < 0, -1, 1))
    q[1:] *= flip[:, None]
    return q


def resample(values, step, start, end, fps):
    """Haluskan (sigma 22 ms, menghapus getar sensor) lalu ambil fps contoh per detik."""
    sigma = 0.022 / step
    reach = int(sigma * 3) + 1
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    kernel /= kernel.sum()
    padded = np.concatenate([np.repeat(values[:1], reach, 0), values, np.repeat(values[-1:], reach, 0)])
    soft = np.stack([np.convolve(padded[:, i], kernel, 'valid') for i in range(values.shape[1])], 1)
    times = np.arange(start, min(end, (len(values) - 1) * step), 1 / fps) / step
    low = np.minimum(times.astype(int), len(values) - 2)
    part = (times - low)[:, None]
    return soft[low] * (1 - part) + soft[low + 1] * part


def convert(path, start, end, fps):
    names, world, place, step = load(path)
    at = {name: i for i, name in enumerate(names)}
    rest = world[0]  # bingkai pertama = pose T
    first = int(start / step)
    # Badan dihadapkan ke depan (+z) menurut arah pinggul rata-rata selama potongan ini.
    facing = (world[first:int(end / step), at['Hips']] @ rest[at['Hips']].T)[:, :, 2].mean(0)
    front = turn(1, np.array(-np.degrees(np.arctan2(facing[0], facing[2]))))
    leg = np.mean([np.linalg.norm(place[0, at[f'{s}UpLeg']] - place[0, at[f'{s}Leg']]) + np.linalg.norm(place[0, at[f'{s}Leg']] - place[0, at[f'{s}Foot']]) for s in ('Left', 'Right')])
    last = int(end / step)
    # Lantai tiap kaki diukur sendiri: penanda di kedua kaki tidak dipasang sama tinggi.
    ground = {name: np.percentile(place[first:last, at[name], 1], 20) for name in ('LeftFoot', 'RightFoot')}
    floor = min(ground.values())
    columns = []
    for name in PARTS:
        q = quaternion(front @ world[1:, at[name]] @ rest[at[name]].T)
        q = resample(q, step, start, end, fps)
        q /= np.linalg.norm(q, axis=1, keepdims=True)
        columns.append(q[:, :3] * np.where(q[:, 3:] < 0, -1, 1) * 32767)
    feet = [(place[1:, at[name]] - [0, ground[name], 0]) @ front.T / leg for name in ('LeftFoot', 'RightFoot')]
    hips = (place[1:, [at['LeftUpLeg'], at['RightUpLeg']]].mean(1) - [0, floor, 0]) @ front.T / leg
    points = [resample(p, step, start, end, fps) for p in (hips, *feet)]
    middle = (points[1] + points[2]).mean(0) / 2 * [1, 0, 1]
    columns += [np.clip((p - middle) * 10000, -32767, 32767) for p in points]
    return np.round(np.concatenate(columns, 1)).astype('<i2')


def main():
    folder = sys.argv[1]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    header, blocks, offset = {}, [], 0
    for name, (source, start, end, fps) in CLIPS.items():
        frames = convert(os.path.join(folder, f'{source}.bvh'), start, end, fps)
        header[name] = [offset, len(frames), fps]
        offset += len(frames)
        blocks.append(frames)
        print(f'{name:10} {source} {len(frames) / fps:5.1f} dtk')
    text = json.dumps(header, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    target = os.path.join(root, 'public', 'models', 'driver-motion.bin')
    with open(target, 'wb') as out:
        out.write(struct.pack('<I', len(text)) + text + np.concatenate(blocks).tobytes())
    print(f'{os.path.getsize(target) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
