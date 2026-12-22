"""Writes the test pictures: photo.png, tall.jpg, moving.gif. Usage: python3 fixtures.py <folder>"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
photo = Image.new('RGB', (900, 600))
photo.putdata([(x * 255 // 900, y * 255 // 600, 120) for y in range(600) for x in range(900)])
d = ImageDraw.Draw(photo)
d.ellipse((350, 200, 550, 400), fill=(250, 210, 60))
photo.save(out / 'photo.png')
photo.rotate(90, expand=True).save(out / 'tall.jpg', quality=90)
frames = []
for i in range(8):
    f = Image.new('RGB', (320, 240), (30, 60, 120))
    ImageDraw.Draw(f).rectangle((i * 35, 90, i * 35 + 60, 150), fill=(240, 80, 80))
    frames.append(f)
frames[0].save(out / 'moving.gif', save_all=True, append_images=frames[1:], duration=100, loop=0)
