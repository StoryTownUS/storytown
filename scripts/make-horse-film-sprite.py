"""Page loader film strip: Muybridge's ORIGINAL 'Sallie Gardner' (1878, public domain, Wikimedia Commons
'Horse_in_Motion_-_Sallie_Gardner_(animation).gif') copied exactly as it is, tinted orange — numbers, track lines, frame — owner's
choice ("looks like a film thing"). 11 frames -> one horizontal strip, 320x223 per cell (2x of the 160x111 shown).
Run: python3 scripts/make-horse-film-sprite.py
"""
from PIL import Image
SRC = 'scripts/horse-in-motion-1878.gif'
OUT = 'public/loader/horse-film.jpg'
CW, CH = 320, 223
im = Image.open(SRC)
n = im.n_frames
strip = Image.new('L', (CW * n, CH))
for i in range(n):
    im.seek(i)
    strip.paste(im.convert('L').resize((CW, CH), Image.LANCZOS), (i * CW, 0))
# Orange film plate (owner): dark -> app near-black, light -> StoryTown orange. Same picture, tinted.
from PIL import ImageOps
strip = ImageOps.colorize(ImageOps.autocontrast(strip, cutoff=1), black=(16, 12, 10), white=(232, 120, 52), mid=(120, 58, 26))
strip.save(OUT, quality=84, optimize=True, progressive=False)
print(OUT, n, 'frames', strip.size)
