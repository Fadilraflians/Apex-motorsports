"""Pembaca minimal file .blend (Blender 2.8x, tanpa kompresi) tanpa perlu memasang Blender.

Cukup untuk mengambil mesh (MVert/MLoop/MPoly/MLoopUV), material, matriks objek, dan parent.
Struktur data dibaca dari blok DNA1 (SDNA) di dalam file itu sendiri.
"""
import re
import struct
from pathlib import Path

import numpy as np


class Blend:
    def __init__(self, path):
        data = Path(path).read_bytes()
        if data[:7] != b'BLENDER':
            raise ValueError('bukan file .blend tanpa kompresi')
        self.ptr = 8 if data[7:8] == b'-' else 4
        self.end = '<' if data[8:9] == b'v' else '>'
        self.version = data[9:12].decode()
        self.data = data
        self.blocks = []
        self.by_addr = {}
        off = 12
        head = struct.Struct(self.end + '4sI' + ('Q' if self.ptr == 8 else 'I') + 'II')
        while off < len(data):
            code, size, addr, sdna, count = head.unpack_from(data, off)
            off += head.size
            block = {'code': code.rstrip(b'\0').decode('latin1'), 'size': size, 'addr': addr, 'sdna': sdna,
                     'count': count, 'off': off}
            self.blocks.append(block)
            if addr:
                self.by_addr[addr] = block
            off += size
            if block['code'] == 'ENDB':
                break
        self._read_dna(next(b for b in self.blocks if b['code'] == 'DNA1'))

    def _read_dna(self, block):
        d = self.data
        off = block['off']
        e = self.end

        def align(o):
            return (o + 3) & ~3

        assert d[off:off + 4] == b'SDNA'
        off += 4
        assert d[off:off + 4] == b'NAME'
        n = struct.unpack_from(e + 'I', d, off + 4)[0]
        off += 8
        names = []
        for _ in range(n):
            j = d.index(b'\0', off)
            names.append(d[off:j].decode('latin1'))
            off = j + 1
        off = align(off)
        assert d[off:off + 4] == b'TYPE'
        n = struct.unpack_from(e + 'I', d, off + 4)[0]
        off += 8
        types = []
        for _ in range(n):
            j = d.index(b'\0', off)
            types.append(d[off:j].decode('latin1'))
            off = j + 1
        off = align(off)
        assert d[off:off + 4] == b'TLEN'
        lens = struct.unpack_from(e + f'{n}H', d, off + 4)
        off = align(off + 4 + 2 * n)
        assert d[off:off + 4] == b'STRC'
        n = struct.unpack_from(e + 'I', d, off + 4)[0]
        off += 8
        structs = []
        for _ in range(n):
            t, nf = struct.unpack_from(e + 'HH', d, off)
            off += 4
            fields = []
            pos = 0
            for _ in range(nf):
                ft, fn = struct.unpack_from(e + 'HH', d, off)
                off += 4
                name = names[fn]
                size = self._field_size(name, lens[ft])
                fields.append((types[ft], name, pos, size))
                pos += size
            structs.append((types[t], fields))
        self.types, self.lens = types, lens
        self.structs = structs
        self.struct_index = {name: i for i, (name, _) in enumerate(structs)}

    def _field_size(self, name, base):
        count = 1
        for m in re.findall(r'\[(\d+)\]', name):
            count *= int(m)
        if name.startswith('*') or name.startswith('(*'):
            return self.ptr * count
        return base * count

    def fields(self, struct_name):
        return {re.sub(r'[\*\[\]0-9()]', '', f[1]) if False else self._clean(f[1]): f for f in self.structs[self.struct_index[struct_name]][1]}

    @staticmethod
    def _clean(name):
        return re.sub(r'\[.*', '', name.replace('*', '').replace('(', '').replace(')', ''))

    def struct_of(self, block):
        return self.structs[block['sdna']][0]

    def get(self, block, field, index=0, struct_name=None):
        """Nilai field dari elemen ke-index di blok."""
        sname = struct_name or self.struct_of(block)
        ftype, fname, pos, size = self.fields(sname)[field]
        size_struct = self.lens[self.types.index(sname)]
        base = block['off'] + index * size_struct + pos
        return self._value(ftype, fname, base, size)

    def _value(self, ftype, fname, base, size):
        d, e = self.data, self.end
        if fname.startswith('*') or fname.startswith('(*'):
            if '[' in fname:
                n = size // self.ptr
                return list(struct.unpack_from(e + ('Q' if self.ptr == 8 else 'I') * n, d, base))
            return struct.unpack_from(e + ('Q' if self.ptr == 8 else 'I'), d, base)[0]
        fmt = {'char': 'b', 'uchar': 'B', 'short': 'h', 'ushort': 'H', 'int': 'i', 'float': 'f', 'double': 'd',
               'int64_t': 'q', 'uint64_t': 'Q'}.get(ftype)
        if ftype == 'char' and '[' in fname:
            raw = d[base:base + size]
            return raw.split(b'\0')[0].decode('latin1')
        if fmt:
            n = size // struct.calcsize(fmt)
            vals = struct.unpack_from(e + fmt * n, d, base)
            return vals[0] if n == 1 else list(vals)
        return base  # struct tertanam: kembalikan offset

    def array(self, addr, struct_name, fields):
        """Array struct di blok beralamat addr -> dict nama_field: np.array."""
        block = self.by_addr.get(addr)
        if block is None:
            return None
        size_struct = self.lens[self.types.index(struct_name)]
        count = block['size'] // size_struct
        raw = np.frombuffer(self.data, np.uint8, count * size_struct, block['off']).reshape(count, size_struct)
        out = {}
        for name, dtype, n in fields:
            ftype, fname, pos, size = self.fields(struct_name)[name]
            out[name] = raw[:, pos:pos + size].copy().view(dtype).reshape(count, n) if n > 1 else raw[:, pos:pos + size].copy().view(dtype)[:, 0]
        return out

    def by_code(self, code):
        return [b for b in self.blocks if b['code'] == code]

    def id_name(self, block):
        return self.get(block, 'name', struct_name=None) if False else self._id_name(block)

    def _id_name(self, block):
        # setiap ID diawali struct ID; field 'name' berada di dalam 'id'
        sname = self.struct_of(block)
        _, _, pos, _ = self.fields(sname)['id']
        _, fname, npos, size = self.fields('ID')['name']
        raw = self.data[block['off'] + pos + npos: block['off'] + pos + npos + size]
        return raw.split(b'\0')[0].decode('latin1')

    def embedded(self, block, field):
        """Offset absolut struct tertanam (mis. Mesh.ldata)."""
        sname = self.struct_of(block)
        _, _, pos, _ = self.fields(sname)[field]
        return block['off'] + pos

    def read_at(self, offset, struct_name, field):
        ftype, fname, pos, size = self.fields(struct_name)[field]
        return self._value(ftype, fname, offset + pos, size)
