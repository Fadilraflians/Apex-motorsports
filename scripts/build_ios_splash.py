"""Gambar pembuka aplikasi terpasang di iPhone/iPad: public/icons/ios/<lebar>x<tinggi>.png.
Ukuran mengikuti IOS_SCREENS di app/layout.tsx. Jalankan dari akar proyek: python scripts/build_ios_splash.py"""
import re
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parent.parent
listed = re.search(r'IOS_SCREENS = \[(.*?)\] as const', (root / 'app/layout.tsx').read_text(encoding='utf-8'), re.S).group(1)
screens = [tuple(map(int, item)) for item in re.findall(r'\[(\d+), (\d+), (\d+)\]', listed)]
icon = Image.open(root / 'public/icons/icon-512.png').convert('RGBA')
output = root / 'public/icons/ios'
output.mkdir(parents=True, exist_ok=True)
total = 0
for width, height, ratio in screens:
    size = (width * ratio, height * ratio)
    page = Image.new('RGB', size, (5, 5, 7))
    edge = round(min(size) * 0.3)
    logo = icon.resize((edge, edge), Image.LANCZOS)
    page.paste(logo, ((size[0] - edge) // 2, (size[1] - edge) // 2), logo)
    path = output / f'{size[0]}x{size[1]}.png'
    page.quantize(64, dither=Image.Dither.NONE).save(path, optimize=True)
    total += path.stat().st_size
print(f'{len(screens)} gambar, {total / 1024:.0f} KB')
