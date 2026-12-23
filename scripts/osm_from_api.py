"""Garis sirkuit dari API OpenStreetMap untuk track_osm.py (pengganti Overpass bila server itu tidak bisa dipakai).

Pakai:
  curl "https://api.openstreetmap.org/api/0.6/map?bbox=BARAT,SELATAN,TIMUR,UTARA" -o map.osm
  python scripts/osm_from_api.py map.osm|folder-petak scripts/osm/{id}.json --hindari pit,kart --wajib nama1,nama2 --panjang 5148

Semua way highway=raceway disimpan dalam format Overpass ("out geom tags"). Bila --wajib diberikan,
dicari satu putaran tertutup (way boleh terbalik arah atau terpotong di persimpangan) yang melewati
semua nama itu dan panjangnya paling dekat dengan --panjang. Untuk sirkuit jalan raya
(bukan raceway) pakai --relasi ID relasi type=circuit: anggotanya dirangkai sesuai urutan relasi.
Putaran disimpan sebagai way tertutup id -1 bernama "GP loop" yang bisa langsung dipakai sebagai start_way.
"""
import argparse
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from collections import defaultdict

import numpy as np


def read_osm(sources, relation=None):
    """Satu atau beberapa berkas .osm (petak berdampingan; way yang muncul di dua petak diambil sekali).

    relation = id relasi type=circuit: way anggotanya ikut disimpan walau bukan raceway (sirkuit jalan raya)."""
    if isinstance(sources, (str, Path)):
        sources = [sources]
    roots = [ET.parse(src).getroot() for src in sources]
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for root in roots for n in root.iter('node')}
    members = set()
    if relation:
        for rel in (r for root in roots for r in root.iter('relation') if r.get('id') == str(relation)):
            members |= {m.get('ref') for m in rel.iter('member') if m.get('type') == 'way'}
    elements, seen = [], set()
    for way in (w for root in roots for w in root.iter('way')):
        if way.get('id') in seen:
            continue
        seen.add(way.get('id'))
        tags = {t.get('k'): t.get('v') for t in way.iter('tag')}
        if tags.get('highway') != 'raceway' and way.get('id') not in members:
            continue
        refs = [nd.get('ref') for nd in way.iter('nd')]
        if not all(r in nodes for r in refs):
            continue
        geometry = [{'lat': nodes[r][0], 'lon': nodes[r][1]} for r in refs]
        elements.append({'type': 'way', 'id': int(way.get('id')), 'tags': tags, 'geometry': geometry})
    return elements


def _key(p):
    return round(p['lat'], 7), round(p['lon'], 7)


def _dist(a, b):
    lat = np.radians((a[0] + b[0]) / 2)
    return float(np.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * np.cos(lat)))


def find_loop(elements, avoid, must, target):
    """Putaran tertutup lewat semua way bernama `must`, panjang terdekat ke target (meter)."""
    ways = [e for e in elements if not any(a in (e['tags'].get('name') or '').lower() for a in avoid)]
    count = defaultdict(int)
    for e in ways:
        keys = [_key(p) for p in e['geometry']]
        for k in set(keys):
            count[k] += 1
        count[keys[0]] += 1
        count[keys[-1]] += 1
    # potong way di setiap persimpangan: sisi graf = potongan way
    edges = []
    for e in ways:
        pts = e['geometry']
        keys = [_key(p) for p in pts]
        start, length = 0, 0.0
        for i in range(1, len(keys)):
            length += _dist(keys[i - 1], keys[i])
            if count[keys[i]] > 1 or i == len(keys) - 1:
                edges.append({'u': keys[start], 'v': keys[i], 'len': length, 'name': (e['tags'].get('name') or '').lower(),
                              'pts': [(p['lat'], p['lon']) for p in pts[start:i + 1]]})
                start, length = i, 0.0
    adj = defaultdict(list)
    for i, e in enumerate(edges):
        adj[e['u']].append((i, e['v']))
        adj[e['v']].append((i, e['u']))
    first = next(i for i, e in enumerate(edges) if must[0] in e['name'])
    home = edges[first]['u']
    found = []

    def names_of(path):
        return ' '.join(edges[i]['name'] for i, _ in path)

    def dfs(node, used, length, path):
        """path = (sisi, simpul asal) agar arah tiap potongan diketahui."""
        if length > target * 1.25:
            return
        if node == home:
            if all(m in names_of(path) for m in must):
                found.append((abs(length - target), length, list(path)))
            return
        for i, nxt in adj[node]:
            if i not in used:
                used.add(i)
                path.append((i, node))
                dfs(nxt, used, length + edges[i]['len'], path)
                path.pop()
                used.discard(i)

    dfs(edges[first]['v'], {first}, edges[first]['len'], [(first, home)])
    if not found:
        raise RuntimeError('tidak ada putaran yang melewati semua nama wajib')
    found.sort(key=lambda f: f[0])
    _, length, path = found[0]
    points = []
    for i, origin in path:
        pts = edges[i]['pts']
        if (round(pts[0][0], 7), round(pts[0][1], 7)) != origin:
            pts = pts[::-1]
        points += pts[(1 if points else 0):]
    names = list(dict.fromkeys(edges[i]['name'] or '-' for i, _ in path))
    return points, length, names


def relation_loop(sources, relation, skip_roles=('pit_lane', 'pitlane', 'pit')):
    """Putaran dari anggota relasi sirkuit, berurutan; tiap way dibalik bila perlu agar tersambung."""
    roots = [ET.parse(src).getroot() for src in sources]
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for root in roots for n in root.iter('node')}
    ways = {w.get('id'): [nd.get('ref') for nd in w.iter('nd')] for root in roots for w in root.iter('way')}
    rel = next(r for root in roots for r in root.iter('relation') if r.get('id') == str(relation))
    order = [m.get('ref') for m in rel.iter('member') if m.get('type') == 'way' and m.get('role') not in skip_roles]
    chain, gaps = [], []
    for k, ref in enumerate(order):
        pts = [nodes[r] for r in ways[ref]]
        if chain:
            end = chain[-1]
            if _dist(end, pts[-1]) < _dist(end, pts[0]):
                pts = pts[::-1]
            gaps.append(_dist(end, pts[0]))
            pts = pts[1:] if gaps[-1] < 0.5 else pts
        elif len(order) > 1:
            # way pertama: arah yang ujungnya menyambung ke way kedua
            nxt = [nodes[r] for r in ways[order[1]]]
            if min(_dist(pts[0], q) for q in (nxt[0], nxt[-1])) < min(_dist(pts[-1], q) for q in (nxt[0], nxt[-1])):
                pts = pts[::-1]
        chain += pts
    closing = _dist(chain[-1], chain[0])
    length = sum(_dist(a, b) for a, b in zip(chain, chain[1:] + chain[:1]))
    return chain, length, max(gaps + [closing])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src', help='berkas .osm, atau folder berisi petak .osm')
    ap.add_argument('dst')
    ap.add_argument('--hindari', default='')
    ap.add_argument('--wajib', default='')
    ap.add_argument('--panjang', type=float, default=0)
    ap.add_argument('--relasi', type=int, default=0, help='id relasi type=circuit (sirkuit jalan raya)')
    args = ap.parse_args()
    src = Path(args.src)
    sources = sorted(src.glob('*.osm')) if src.is_dir() else [src]
    elements = read_osm(sources, args.relasi)
    if args.relasi:
        points, length, gap = relation_loop(sources, args.relasi)
        print(f'putaran relasi {length:.0f} m, celah sambungan terbesar {gap:.1f} m')
        elements.append({'type': 'way', 'id': -1, 'tags': {'name': 'GP loop', 'sport': 'motor', 'highway': 'raceway'},
                         'geometry': [{'lat': a, 'lon': b} for a, b in points + points[:1]]})
    elif args.wajib:
        avoid = [w.strip().lower() for w in args.hindari.split(',') if w.strip()]
        must = [w.strip().lower() for w in args.wajib.split(',') if w.strip()]
        points, length, names = find_loop(elements, avoid, must, args.panjang)
        print(f'putaran {length:.0f} m:', ' > '.join(names))
        elements.append({'type': 'way', 'id': -1, 'tags': {'name': 'GP loop', 'sport': 'motor', 'highway': 'raceway'},
                         'geometry': [{'lat': a, 'lon': b} for a, b in points + points[:1]]})
    with open(args.dst, 'w', encoding='utf-8') as f:
        json.dump({'elements': elements}, f, ensure_ascii=False)
    print(len(elements), 'way disimpan ke', args.dst)


if __name__ == '__main__':
    main()
