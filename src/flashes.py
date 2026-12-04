"""Find 1-3 frame flashes: a frame that differs from the one before, after which the video
returns to (nearly) that earlier frame. Tile-based, so a small popover or highlight counts.

usage: python3 src/flashes.py video.mp4
Prints one line per flash (frame, time, length in frames, changed tiles); none means clean.
"""
import subprocess
import sys

import numpy as np

W, H, T = 192, 108, 12  # analysis size and tile size
video = sys.argv[1]
raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', video, '-vf', f'scale={W}:{H},format=gray',
                      '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
fps = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=r_frame_rate',
                      '-of', 'csv=p=0', video], capture_output=True, text=True).stdout.strip()
num, den = (int(x) for x in fps.split('/'))
frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.int16)


def tiles(a, b):
    d = np.abs(a - b)
    return d[:H // T * T, :W // T * T].reshape(H // T, T, W // T, T).mean(axis=(1, 3))


found = 0
for i in range(1, len(frames) - 1):
    jump = tiles(frames[i], frames[i - 1])
    changed = jump > 12
    if not changed.any():
        continue
    for k in range(1, 4):
        if i + k >= len(frames):
            break
        back = tiles(frames[i + k], frames[i - 1])
        if (back[changed] < 4).mean() > 0.8:
            print('frame %d t=%.3f len=%d tiles=%d' % (i, i * den / num, k, int(changed.sum())))
            found += 1
            break
print(f'{found} flash(es) in {len(frames)} frames')
