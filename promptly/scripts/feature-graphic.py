"""Google Play feature graphic (1024x500, no alpha) from the app icon and brand colors.

Draft: the name is a working name. Re-run after the final name:  python3 scripts/feature-graphic.py
Writes store/play/feature-graphic.png.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1024, 500
VIOLET, VIOLET_DARK, WHITE, SOFT = (109, 94, 245), (75, 60, 210), (255, 255, 255), (236, 233, 255)
FONTS = Path('/usr/share/fonts/opentype/inter')

img = Image.new('RGB', (W, H), VIOLET)
draw = ImageDraw.Draw(img)
# Soft diagonal gradient, darker toward the bottom right.
for y in range(H):
    t = y / H
    draw.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * t * 0.6) for a, b in zip(VIOLET, VIOLET_DARK)))

icon = Image.open(ROOT / 'assets/icon.png').convert('RGB').resize((220, 220), Image.LANCZOS)
mask = Image.new('L', icon.size, 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, *icon.size], radius=48, fill=255)
img.paste(icon, (80, (H - 220) // 2), mask)

title = ImageFont.truetype(str(FONTS / 'Inter-Bold.otf'), 76)
sub = ImageFont.truetype(str(FONTS / 'Inter-Regular.otf'), 36)
x = 350
draw.text((x, 150), 'Camfident', font=title, fill=WHITE)
draw.text((x, 252), 'Teleprompter that', font=sub, fill=SOFT)
draw.text((x, 298), 'follows your voice', font=sub, fill=SOFT)

out = ROOT / 'store/play/feature-graphic.png'
img.save(out)
print(out, img.size, img.mode)
