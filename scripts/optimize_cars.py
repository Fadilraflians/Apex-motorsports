"""Membuat versi ringan dari model mobil agar cepat tampil.

Sumber : "Mobil Sport/*.glb" dan "Mobil Sport/new car/*.glb", "Mobil Sport/new car/source/*.glb" (tidak diubah)
Hasil  : "public/cars/*.glb"
Pakai  : python scripts/optimize_cars.py [nama-model ...]     (butuh numpy)

Yang dilakukan:
  * menggabungkan ribuan potongan mesh menjadi satu per material (draw call jauh berkurang)
  * membuang data yang tidak dipakai (tangent, UV cadangan, warna vertex putih)
  * memadatkan posisi dan normal (KHR_mesh_quantization)
  * mengganti kaca "transmission" yang berat dengan transparansi biasa
  * menyamakan arah putar segitiga dengan normalnya (terbalik = cat memantul seperti krom)
  * membetulkan material yang rusak saat diekspor dari .fbx/.blend (MATERIALS)
Tekstur disalin apa adanya.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'Mobil Sport'
TARGET = ROOT / 'public' / 'cars'

DTYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
WIDTHS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
# Bagian yang bukan mobil (alas pajangan, bidang bayangan) dibuang: nama model -> awalan nama material.
DROP = {
    '2022__mercedes-amg_one_livery_thx_1.2k': ('Metal_-_Car', 'Glass_-_Glass', 'Misc'),
    # Pelat lampu bawah (neon) yang lebih besar dari mobil: tampak seperti alas hitam.
    '1994_toyota_supra_mk_iv_bomex_fast__furious': ('Toyota_SupraMKIVF1_1994UnderLightingA',),
    # Driver bawaan model (helm, baju, sarung tangan, sepatu): bertumpuk dengan driver permainan.
    'alpine_a424': ('mat_28.', 'mat_51.', 'mat_52.', 'mat_53.'),
}
# Model yang depannya menghadap -z diputar 180 derajat agar depan = +z seperti mobil lain (permainan memakai +z).
TURN = {'2022__mercedes-amg_one_livery_thx_1.2k', '2022_lamborghini_countach_lpi800'}


def paint(color, metal=0.0, rough=0.5, alpha=None, glow=None):
    """Isi material polos: alpha = tembus pandang, glow = warna lampu menyala."""
    patch = {'pbrMetallicRoughness': {'baseColorFactor': [*color, 1 if alpha is None else alpha],
                                      'metallicFactor': metal, 'roughnessFactor': rough},
             'alphaMode': 'OPAQUE' if alpha is None else 'BLEND'}
    if glow:
        patch['emissiveFactor'] = list(glow)
    return patch


def solid(metal=0.0, rough=0.4):
    """Material bertekstur yang saluran alfanya peta kilap, bukan tembus pandang."""
    return {'keep': True, 'alphaMode': 'OPAQUE', 'pbrMetallicRoughness': {'metallicFactor': metal, 'roughnessFactor': rough}}


BLACK_GLOSS = paint((0.012, 0.012, 0.014), 0.1, 0.18)
CARBON = paint((0.02, 0.02, 0.022), 0.3, 0.35)
# Material yang rusak saat dikonversi: nama model -> {nama material: isi baru}.
MATERIALS = {
    # FBX: alfa tekstur = peta kilap (bodi jadi berbayang), dan bagian tanpa tekstur jadi putih polos.
    '2023_cadillac_v-series_r': {
        'CARPAINT': solid(0.0, 0.28), 'EXT_Tyres': solid(0.0, 0.85), 'BRAKE_DISC': solid(0.5, 0.45),
        'EXT_GRILL': solid(0.0, 0.7), 'mat_153': solid(0.0, 0.3), 'STEER_DISPLAY': solid(0.0, 0.3), 'STEER_BUTTON': solid(0.0, 0.5),
        'EXT_WINDOWS_BLACK': BLACK_GLOSS, 'mat_154': CARBON, 'mat_137': CARBON, 'mat_152': CARBON, 'mat_155': CARBON,
        'mat_157': CARBON, 'mat_158': CARBON, 'mat_182': BLACK_GLOSS, 'mat_189': CARBON, 'ALX': CARBON, 'STEER_CARBON': CARBON,
        'MIRROR': paint((0.85, 0.87, 0.9), 1.0, 0.04), 'DISPLAY_GLASS': paint((0.02, 0.02, 0.02), 0.0, 0.05, alpha=0.15),
        'LIGHTS_GLASS': paint((0.75, 0.8, 0.85), 0.0, 0.04, alpha=0.16),
        'LIGHTS_POS': paint((0.9, 0.92, 0.95), 0.0, 0.3, glow=(0.75, 0.8, 0.9)),
        'LEDGREEN': paint((0.05, 0.6, 0.1), glow=(0.05, 0.6, 0.1)), 'LEDYELLOW': paint((0.8, 0.5, 0.05), glow=(0.7, 0.4, 0.03)),
        'LEDRED': paint((0.7, 0.03, 0.03), glow=(0.7, 0.03, 0.03)),
    },
    # .blend: kaca dan sisipan pelek memakai node yang tidak ikut terekspor, jadinya putih.
    '2017_lamborghini_terzo_millennio': {
        'Vitres': paint((0.015, 0.018, 0.024), 0.0, 0.04, alpha=0.62),
        'Material.026': BLACK_GLOSS, 'Material.049': paint((0.03, 0.03, 0.034), 0.7, 0.3),
    },
    # Kanopi hitam pekat: pandangan driver tertutup. Telapak ban dan cakram rem aslinya putih polos.
    'lamborghini_gt_vision': {
        'Material.004': paint((0.004, 0.005, 0.012), 0.0, 0.03, alpha=0.6),
        'Material.036': paint((0.012, 0.012, 0.013), 0.0, 0.88), 'Material.032': paint((0.23, 0.235, 0.245), 0.85, 0.42),
    },
}


def fix_materials(materials, stem):
    """Terapkan MATERIALS ke material model `stem`."""
    table = MATERIALS.get(stem)
    if not table:
        return
    for material in materials:
        # specularFactor 0 (bawaan konversi FBX) menghilangkan semua kilap cat dan kaca.
        specular = material.get('extensions', {}).get('KHR_materials_specular')
        if specular and specular.get('specularFactor') == 0:
            del material['extensions']['KHR_materials_specular']
        patch = table.get(material.get('name'))
        if not patch:
            continue
        pbr = dict(patch['pbrMetallicRoughness'])
        if patch.get('keep'):
            pbr = {**material.get('pbrMetallicRoughness', {}), **pbr}
        material['pbrMetallicRoughness'] = pbr
        material['alphaMode'] = patch['alphaMode']
        if 'emissiveFactor' in patch:
            material['emissiveFactor'] = patch['emissiveFactor']


def read_glb(path):
    data = path.read_bytes()
    json_length = struct.unpack('<I', data[12:16])[0]
    document = json.loads(data[20:20 + json_length])
    binary = data[20 + json_length + 8:]
    return document, binary


def read_accessor(document, binary, index):
    accessor = document['accessors'][index]
    view = document['bufferViews'][accessor['bufferView']]
    dtype = np.dtype(DTYPES[accessor['componentType']])
    width = WIDTHS[accessor['type']]
    count = accessor['count']
    offset = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    item = dtype.itemsize * width
    stride = view.get('byteStride', item)
    raw = np.frombuffer(binary, np.uint8, count=(count - 1) * stride + item, offset=offset)
    if stride != item:
        raw = np.lib.stride_tricks.as_strided(raw, (count, item), (stride, 1))
    values = np.ascontiguousarray(raw).reshape(-1).view(dtype).reshape(count, width)
    if accessor.get('normalized') and dtype.kind in 'iu':
        values = values.astype(np.float32) / np.iinfo(dtype).max
    return values


def node_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], np.float64).reshape(4, 4).T
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    rotation = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ])
    matrix = np.eye(4)
    matrix[:3, :3] = rotation * np.array(node.get('scale', [1, 1, 1]))
    matrix[:3, 3] = node.get('translation', [0, 0, 0])
    return matrix


def texture_slots(value, found):
    """Mengumpulkan nomor set UV dari semua referensi tekstur di dalam material."""
    if isinstance(value, dict):
        for key, child in value.items():
            if key.endswith('Texture') and isinstance(child, dict) and 'index' in child:
                transform = child.get('extensions', {}).get('KHR_texture_transform', {})
                found.add(transform.get('texCoord', child.get('texCoord', 0)))
            texture_slots(child, found)
    elif isinstance(value, list):
        for child in value:
            texture_slots(child, found)
    return found


def simplify_glass(material):
    extensions = material.get('extensions', {})
    transmission = extensions.pop('KHR_materials_transmission', None)
    extensions.pop('KHR_materials_volume', None)
    if transmission is None:
        return
    amount = transmission.get('transmissionFactor', 0)
    if amount <= 0 and 'transmissionTexture' not in transmission:
        return
    pbr = material.setdefault('pbrMetallicRoughness', {})
    color = pbr.get('baseColorFactor', [1, 1, 1, 1])
    alpha = min(color[3], max(0.18, 1 - 0.75 * amount))
    pbr['baseColorFactor'] = color[:3] + [alpha]
    material['alphaMode'] = 'BLEND'


def optimize(source, target):
    document, binary = read_glb(source)
    materials = document.get('materials', [])
    fix_materials(materials, Path(source).stem)

    # Material yang isinya persis sama digabung.
    unique, remap, seen = [], {}, {}
    for index, material in enumerate(materials):
        key = json.dumps(material, sort_keys=True)
        if key not in seen:
            seen[key] = len(unique)
            unique.append(json.loads(key))
        remap[index] = seen[key]

    instances = []

    def visit(index, parent):
        node = document['nodes'][index]
        matrix = parent @ node_matrix(node)
        if 'mesh' in node:
            instances.extend((p, matrix) for p in document['meshes'][node['mesh']]['primitives'])
        for child in node.get('children', []):
            visit(child, matrix)

    start = np.diag([-1.0, 1.0, -1.0, 1.0]) if Path(source).stem in TURN else np.eye(4)
    for root in document['scenes'][document.get('scene', 0)]['nodes']:
        visit(root, start)

    groups = {}
    drop = DROP.get(Path(source).stem, ())
    for primitive, matrix in instances:
        if primitive.get('mode', 4) != 4:
            continue
        if drop and 'material' in primitive and materials[primitive['material']].get('name', '').startswith(drop):
            continue
        material_index = remap.get(primitive.get('material'), None)
        material = unique[material_index] if material_index is not None else {}
        attributes = primitive['attributes']
        position = read_accessor(document, binary, attributes['POSITION']).astype(np.float64)
        position = position @ matrix[:3, :3].T + matrix[:3, 3]
        part = {'POSITION': position}

        if 'NORMAL' in attributes:
            normal_matrix = np.linalg.pinv(matrix[:3, :3]).T
            normal = read_accessor(document, binary, attributes['NORMAL']) @ normal_matrix.T
            normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
            part['NORMAL'] = normal

        for slot in sorted(texture_slots(material, set())):
            name = f'TEXCOORD_{slot}'
            if name in attributes:
                part[name] = read_accessor(document, binary, attributes[name]).astype(np.float32)

        if 'COLOR_0' in attributes:
            color = read_accessor(document, binary, attributes['COLOR_0']).astype(np.float32)
            if color.min() < 0.996:
                if color.shape[1] == 3:
                    color = np.column_stack([color, np.ones(len(color))])
                part['COLOR_0'] = color

        if 'indices' in primitive:
            indices = read_accessor(document, binary, primitive['indices']).reshape(-1).astype(np.int64)
        else:
            indices = np.arange(len(position))
        indices = indices[:len(indices) // 3 * 3]
        if np.linalg.det(matrix[:3, :3]) < 0:  # cermin: balik arah segitiga
            indices = indices.reshape(-1, 3)[:, ::-1].reshape(-1)

        if 'NORMAL' in part and len(indices):
            # Permukaan yang arah putarnya berlawanan dengan normal diterangi dari sisi salah: samakan.
            faces = indices.reshape(-1, 3)
            corner = position[faces]
            facing = np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
            wrong = (facing * part['NORMAL'][faces].sum(1)).sum(1) < 0
            indices = np.where(wrong[:, None], faces[:, ::-1], faces).reshape(-1)

        key = (material_index, tuple(sorted(part)))
        groups.setdefault(key, []).append((part, indices))

    everything = np.concatenate([part['POSITION'] for group in groups.values() for part, _ in group])
    low, high = everything.min(0), everything.max(0)
    center = (low + high) / 2
    half = float((high - low).max() / 2) or 1.0

    out_binary = bytearray()
    views, accessors, primitives = [], [], []

    def add_view(blob, view_target=None, stride=None):
        while len(out_binary) % 4:
            out_binary.append(0)
        view = {'buffer': 0, 'byteOffset': len(out_binary), 'byteLength': len(blob)}
        if view_target:
            view['target'] = view_target
        if stride:
            view['byteStride'] = stride
        out_binary.extend(blob)
        views.append(view)
        return len(views) - 1

    for (material_index, names), parts in groups.items():
        columns = {}
        for name in names:
            values = np.concatenate([part[name] for part, _ in parts])
            if name == 'POSITION':
                packed = np.zeros((len(values), 4), np.int16)
                packed[:, :3] = np.round((values - center) / half * 32767)
            elif name == 'NORMAL':
                packed = np.zeros((len(values), 4), np.int8)
                packed[:, :3] = np.round(np.clip(values, -1, 1) * 127)
            elif name == 'COLOR_0':
                packed = np.round(np.clip(values, 0, 1) * 255).astype(np.uint8)
            else:
                packed = np.ascontiguousarray(values, np.float32)
            columns[name] = np.ascontiguousarray(packed)

        offsets = np.cumsum([0] + [len(part['POSITION']) for part, _ in parts[:-1]])
        indices = np.concatenate([index + offset for (_, index), offset in zip(parts, offsets)])

        # Satukan vertex yang identik dan buang yang tidak dipakai.
        rows = np.concatenate([columns[n].reshape(len(columns[n]), -1).view(np.uint8) for n in names], axis=1)
        keys = np.ascontiguousarray(rows).view(np.dtype((np.void, rows.shape[1]))).reshape(-1)
        _, first, inverse = np.unique(keys, return_index=True, return_inverse=True)
        indices = inverse.reshape(-1)[indices]
        used, indices = np.unique(indices, return_inverse=True)
        # Urutkan vertex sesuai urutan pemakaian agar ramah cache GPU.
        _, first_use = np.unique(indices, return_index=True)
        order = np.argsort(first_use)
        rank = np.empty_like(order)
        rank[order] = np.arange(len(order))
        indices = rank[indices.reshape(-1)]
        source_rows = first[used][order]

        attributes = {}
        for name in names:
            data = columns[name][source_rows]
            count = len(data)
            stride = data.dtype.itemsize * data.shape[1]
            accessor = {'bufferView': add_view(data.tobytes(), 34962, stride), 'count': count}
            if name == 'POSITION':
                accessor.update(componentType=5122, type='VEC3', normalized=True,
                                min=data[:, :3].min(0).tolist(), max=data[:, :3].max(0).tolist())
            elif name == 'NORMAL':
                accessor.update(componentType=5120, type='VEC3', normalized=True)
            elif name == 'COLOR_0':
                accessor.update(componentType=5121, type='VEC4', normalized=True)
            else:
                accessor.update(componentType=5126, type='VEC2')
            accessors.append(accessor)
            attributes[name] = len(accessors) - 1

        short = len(source_rows) <= 65535
        blob = indices.astype(np.uint16 if short else np.uint32).tobytes()
        accessors.append({'bufferView': add_view(blob, 34963), 'componentType': 5123 if short else 5125,
                          'count': int(len(indices)), 'type': 'SCALAR'})
        primitive = {'attributes': attributes, 'indices': len(accessors) - 1}
        if material_index is not None:
            primitive['material'] = material_index
        primitives.append(primitive)

    images = []
    for image in document.get('images', []):
        image = dict(image)
        if 'bufferView' in image:
            view = document['bufferViews'][image['bufferView']]
            start = view.get('byteOffset', 0)
            image['bufferView'] = add_view(binary[start:start + view['byteLength']])
        images.append(image)

    for material in unique:
        simplify_glass(material)
        if not material.get('extensions', True):
            del material['extensions']

    dropped = {'KHR_materials_transmission', 'KHR_materials_volume'}
    used_extensions = sorted(set(document.get('extensionsUsed', [])) - dropped | {'KHR_mesh_quantization'})

    result = {
        'asset': document['asset'],
        'extensionsUsed': used_extensions,
        'extensionsRequired': sorted(set(document.get('extensionsRequired', [])) - dropped | {'KHR_mesh_quantization'}),
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, 'translation': center.tolist(), 'scale': [half, half, half]}],
        'meshes': [{'primitives': primitives}],
        'materials': unique,
        'accessors': accessors,
        'bufferViews': views,
    }
    for key in ('textures', 'samplers'):
        if key in document:
            result[key] = document[key]
    if images:
        result['images'] = images

    while len(out_binary) % 4:
        out_binary.append(0)
    result['buffers'] = [{'byteLength': len(out_binary)}]
    text = json.dumps(result, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(out_binary)
    target.write_bytes(
        struct.pack('<4sII', b'glTF', 2, total)
        + struct.pack('<I4s', len(text), b'JSON') + text
        + struct.pack('<I4s', len(out_binary), b'BIN\0') + bytes(out_binary)
    )
    return len(instances), len(primitives)


def main():
    TARGET.mkdir(parents=True, exist_ok=True)
    wanted = sys.argv[1:]
    before = after = 0
    for source in sorted([*SOURCE.glob('*.glb'), *(SOURCE / 'new car').glob('*.glb'), *(SOURCE / 'new car' / 'source').glob('*.glb'), *(SOURCE / 'new car' / 'converted').glob('*.glb')]):
        if wanted and source.stem not in wanted:
            continue
        target = TARGET / source.name
        parts, merged = optimize(source, target)
        size_in, size_out = source.stat().st_size, target.stat().st_size
        before += size_in
        after += size_out
        print(f'{source.stem[:44]:44} {size_in / 1e6:5.1f} -> {size_out / 1e6:5.1f} MB   potongan {parts:4} -> {merged}', flush=True)
    print(f'TOTAL {before / 1e6:.0f} -> {after / 1e6:.0f} MB')


if __name__ == '__main__':
    main()
