"""Social preview card (Open Graph / Twitter, 1200x630, no alpha) for the landing and support pages.

Same style as the Play feature graphic (scripts/feature-graphic.py): the app icon on the brand
violet gradient with the working name and the one-line pitch. Draft: re-run after the final name:
    python3 scripts/og-image.py
Writes ../apps/promptly/og-image.png (the pages reference it by absolute URL in og:image).
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1200, 630
VIOLET, VIOLET_DARK, WHITE, SOFT = (109, 94, 245), (75, 60, 210), (255, 255, 255), (236, 233, 255)
FONTS = Path('/usr/share/fonts/opentype/inter')
ICON = 260

img = Image.new('RGB', (W, H), VIOLET)
draw = ImageDraw.Draw(img)
# Soft diagonal gradient, darker toward the bottom right (as in the feature graphic).
for y in range(H):
    t = y / H
    draw.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * t * 0.6) for a, b in zip(VIOLET, VIOLET_DARK)))

icon = Image.open(ROOT / 'assets/icon.png').convert('RGB').resize((ICON, ICON), Image.LANCZOS)
mask = Image.new('L', icon.size, 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, *icon.size], radius=56, fill=255)
img.paste(icon, (100, (H - ICON) // 2), mask)

title = ImageFont.truetype(str(FONTS / 'Inter-Bold.otf'), 92)
sub = ImageFont.truetype(str(FONTS / 'Inter-Regular.otf'), 44)
x = 420
draw.text((x, 190), 'Camfident', font=title, fill=WHITE)
draw.text((x, 314), 'Teleprompter that', font=sub, fill=SOFT)
draw.text((x, 370), 'follows your voice', font=sub, fill=SOFT)

out = ROOT.parent / 'apps/promptly/og-image.png'
img.save(out, optimize=True)
print(out, img.size, img.mode)
