# One-off: desktop app icons cropped from the game's own Kyoko render (previews/cover/kyoko_happy.png, the cover art
# source; previews/ is not in git). Crop and scale only: a square on her face, rounded corners for macOS.
# Writes desktop/icon.png (window icon), icons/icon.ico (Windows), icons/icon.icns (macOS, via iconutil).
# Outputs are kept in git, build.mjs does not rerun this.   Run: python3 -I desktop/make-icons.py   (needs Pillow)
import os, subprocess, tempfile
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'previews', 'cover', 'kyoko_happy.png')
face = Image.open(SRC).convert('RGBA').crop((590, 770, 1410, 1590))   # hood ears to the cape button

square = face.resize((1024, 1024), Image.LANCZOS)
square.resize((512, 512), Image.LANCZOS).save(os.path.join(HERE, 'icon.png'))
square.save(os.path.join(HERE, 'icons', 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

# macOS: the art on the standard 824 px rounded square inside a 1024 px canvas
S, PAD, R = 824, 100, 185
mask = Image.new('L', (S * 4, S * 4), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S * 4 - 1, S * 4 - 1), radius=R * 4, fill=255)
mask = mask.resize((S, S), Image.LANCZOS)
mac = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
mac.paste(face.resize((S, S), Image.LANCZOS), (PAD, PAD), mask)
with tempfile.TemporaryDirectory() as tmp:   # (iconutil: Pillow's own .icns has no 16 and 32 px entries)
    iconset = os.path.join(tmp, 'icon.iconset'); os.mkdir(iconset)
    for px in (16, 32, 128, 256, 512):
        mac.resize((px, px), Image.LANCZOS).save(os.path.join(iconset, 'icon_%dx%d.png' % (px, px)))
        mac.resize((px * 2, px * 2), Image.LANCZOS).save(os.path.join(iconset, 'icon_%dx%d@2x.png' % (px, px)))
    subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', os.path.join(HERE, 'icons', 'icon.icns')], check=True)
print('icons written')
