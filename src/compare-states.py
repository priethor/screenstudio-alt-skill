"""Compare two sets of state stills (one PNG per mark) and say which states changed.

usage: python3 src/compare-states.py OLD_DIR NEW_DIR

For each state: `unchanged`, `nearly the same` (under 0.05% of the piece: a caret, antialiasing)
or `CHANGED`, with how much of the piece differs and where, plus a picture with the changes
outlined in red (NEW_DIR/<state>.diff.png). A state that is new or gone is listed as such. Exit code 0 always:
this is a report, the person decides whether a change matters.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

old_dir, new_dir = sys.argv[1], sys.argv[2]
names = lambda d: {f[:-4] for f in os.listdir(d) if f.endswith('.png') and not f.endswith('.diff.png')}
old, new = names(old_dir), names(new_dir)
THRESHOLD = 24  # per channel, alpha included: antialiasing noise stays under it


def describe(name):
    a = Image.open(os.path.join(old_dir, name + '.png')).convert('RGBA')
    b = Image.open(os.path.join(new_dir, name + '.png')).convert('RGBA')
    if a.size != b.size:
        return f'CHANGED   size {a.size[0]}x{a.size[1]} → {b.size[0]}x{b.size[1]}'
    diff = np.abs(np.asarray(a, np.int16) - np.asarray(b, np.int16)).max(axis=2) > THRESHOLD
    share = diff.mean()
    if share == 0:
        return 'unchanged'
    ys, xs = np.nonzero(diff)
    box = (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max()))
    where = f'around x {box[0]}-{box[2]}, y {box[1]}-{box[3]} (capture px)'
    # A renamed button is a fraction of a percent of the piece, so the bar for noise is low.
    if share < 0.0005:
        return f'nearly the same ({share:.2%}, {where})'
    marked = b.copy()
    ImageDraw.Draw(marked).rectangle(box, outline=(255, 40, 40, 255), width=6)
    out = os.path.join(new_dir, name + '.diff.png')
    marked.save(out)
    return f'CHANGED   {share:.2%} of the piece, {where} → {out}'


print('States against the last recording:')
for name in sorted(old | new):
    if name not in new:
        print(f'  {name:16} gone (no mark with this name any more)')
    elif name not in old:
        print(f'  {name:16} new')
    else:
        print(f'  {name:16} {describe(name)}')
