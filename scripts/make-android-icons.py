#!/usr/bin/env python3
# Regenerates the Android launcher icons and splash screens from the BoreRecord
# mark (src/assets/borerecord-mark.svg, viewBox 56x42; the shapes are drawn
# here), keeping each existing file's pixel size. Needs Pillow.
#   python3 scripts/make-android-icons.py            production icons and splash
#   python3 scripts/make-android-icons.py --staging  the test app's amber icons
#                                                    (android/app/src/staging/res)
import glob, os, sys
from PIL import Image, ImageDraw

RES = 'android/app/src/main/res'
STAGING = '--staging' in sys.argv
NAVY, TEAL, WHITE, PAPER, AMBER = '#0B1F33', '#0E8A86', '#FFFFFF', '#F4F7FA', '#F59E0B'
SS = 4  # supersampling for smooth edges

def mark(draw, cx, cy, width, bars):
    s = width / 56
    ox, oy = cx - 28 * s, cy - 21 * s
    R = lambda x, y, w, h: (ox + x * s, oy + y * s, ox + (x + w) * s, oy + (y + h) * s)
    for x, y, w in ((0, 1, 56), (8, 12.5, 40), (14.5, 24, 27.5)):
        draw.rounded_rectangle(R(x, y, w, 6), radius=3 * s, fill=bars)
    draw.rectangle(R(27, 1, 4, 34), fill=TEAL)
    draw.ellipse(R(24.5, 32.5, 9, 9), fill=TEAL)

def render(path, size, bg, shape, mark_frac, bars=NAVY, out=None):
    W, H = size[0] * SS, size[1] * SS
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if shape == 'full':
        d.rectangle((0, 0, W, H), fill=bg)
    elif shape == 'square':
        m = W * 0.04
        d.rounded_rectangle((m, m, W - m, H - m), radius=W * 0.18, fill=bg)
    elif shape == 'round':
        m = W * 0.04
        d.ellipse((m, m, W - m, H - m), fill=bg)
    if mark_frac:
        mark(d, W / 2, H / 2, min(W, H) * mark_frac, bars)
    img = im.resize(size, Image.LANCZOS)
    mode = Image.open(path).mode
    os.makedirs(os.path.dirname(out or path), exist_ok=True)
    (img if mode == 'RGBA' else img.convert(mode)).save(out or path, optimize=True)

if STAGING:
    # Same mark on amber, so testers cannot mistake the test app for the real one.
    # Only these override main; the foreground and splash are shared.
    for f in glob.glob(f'{RES}/mipmap-*/ic_launcher*.png'):
        size, name = Image.open(f).size, os.path.basename(f)
        out = f.replace('/main/', '/staging/')
        shape = {'ic_launcher.png': ('square', 0.6), 'ic_launcher_round.png': ('round', 0.56),
                 'ic_launcher_background.png': ('full', 0)}.get(name)
        if shape:
            render(f, size, AMBER, *shape, out=out)
    print('done'); sys.exit()

for f in glob.glob(f'{RES}/mipmap-*/*.png'):
    size, name = Image.open(f).size, os.path.basename(f)
    {
        'ic_launcher.png': lambda: render(f, size, WHITE, 'square', 0.6),
        'ic_launcher_round.png': lambda: render(f, size, WHITE, 'round', 0.56),
        'ic_launcher_foreground.png': lambda: render(f, size, None, None, 0.6),
        'ic_launcher_background.png': lambda: render(f, size, WHITE, 'full', 0),
    }[name]()

for f in glob.glob(f'{RES}/drawable*/splash.png'):
    night = '-night' in f
    render(f, Image.open(f).size, NAVY if night else PAPER, 'full', 0.3,
           bars=PAPER if night else NAVY)
print('done')
