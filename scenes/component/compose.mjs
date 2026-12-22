#!/usr/bin/env node
// Compose a recorded component (record.mjs output) over an animated backdrop, with a camera
// that always drifts after the action and a synthetic macOS pointer, and render it.
//
//   node scenes/component/compose.mjs clip.json [--size 1080x1080] [--backdrop circuit]
//        [--zoom none|calm|standard|lively] [--out file.mp4] [--quality draft|standard|high] [--fps 60]
//
// clip.json (paths relative to it; everything but `clip` optional):
//   { "clip": "rec-dir", "out": "clip.mp4", "size": [1080, 1080], "backdrop": "circuit",
//     "palette": { "pulse": "#55e6ff" }, "cursor": true,
//     "camera": { "home": [x, y], "zoom": [[t, z], ...], "look": [{ "from": t, "to": t, "x": x, "y": y } or "dx"/"dy"],
//                 "level": "standard", "nudge": 0.12, "spring": 2.6 } }
// Times are seconds or "<mark>±s" / "end-s"; zoom values are numbers or "fit" / "fit*1.1"
// (fit = the recorded target filling ~82% of the frame). x/y are in recording px.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENES = path.dirname(HERE);
const CURSORS = path.join(os.homedir(), '.cache/screenstudio-cursors');
const KINDS = ['default', 'pointer', 'text'];

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? fallback : argv[i + 1];
};
if (!argv[0]) {
	console.error('usage: compose.mjs clip.json [--size WxH] [--backdrop name] [--out file.mp4] [--quality high]');
	process.exit(2);
}
const configFile = path.resolve(argv[0]);
const base = path.dirname(configFile);
const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const recDir = path.resolve(base, cfg.clip);
const rec = JSON.parse(fs.readFileSync(path.join(recDir, 'component.json'), 'utf8'));
const [SW, SH] = opt('size') ? opt('size').split('x').map(Number) : (cfg.size || [1080, 1080]);
const backdrop = opt('backdrop', cfg.backdrop || 'circuit');
const FPS = Number(opt('fps', rec.fps));
const N = Math.round(rec.duration * FPS);
const dur = N / FPS;
const out = opt('out') ? path.resolve(opt('out')) : path.resolve(base, cfg.out || `${path.basename(recDir)}-${backdrop}-${SW}x${SH}.mp4`);
const camCfg = cfg.camera || {};
const T = rec.target;

const time = (v) => {
	if (typeof v === 'number') return v;
	const m = /^([\w-]+?)\s*([+-]\s*[\d.]+)?$/.exec(String(v));
	const at = m && (m[1] === 'end' ? dur : rec.marks[m[1]]);
	if (at === undefined || !m) throw new Error(`unknown time ${v} (marks: ${Object.keys(rec.marks).join(', ')})`);
	return at + (m[2] ? Number(m[2].replace(/\s/g, '')) : 0);
};
const fit = 0.82 * Math.min(SW / T.width, SH / T.height);
const zoomVal = (v) => (typeof v === 'number' ? v : fit * Number(String(v).replace(/^fit\*?/, '') || 1));
// How much the camera moves, as one setting. Zooms are written for `standard`; the level
// scales how far each one strays from `fit` and how quickly the camera follows. `none` keeps
// the camera still on the piece.
const LEVELS = { none: { k: 0, w: 1 }, calm: { k: 0.5, w: 0.7 }, standard: { k: 1, w: 1 }, lively: { k: 1.6, w: 1.4 } };
const level = opt('zoom', camCfg.level || 'standard');
if (!LEVELS[level]) throw new Error(`unknown zoom level ${level} (${Object.keys(LEVELS).join(', ')})`);
const { k: strength, w: pace } = LEVELS[level];
const zoomKeys = (camCfg.zoom || [[0, 'fit*0.88'], [0.5, 'fit*0.88'], [1.8, 'fit'], ['end-0.8', 'fit*1.03'], ['end', 'fit*0.97']])
	.map(([t, z]) => [time(t), fit * (1 + (zoomVal(z) / fit - 1) * strength)]);
const home = camCfg.home || [T.x + T.width / 2, T.y + T.height / 2];
// A look is an absolute spot (x, y) or an offset from home (dx, dy), in recording px.
const looks = level === 'none' ? [] : (camCfg.look || []).map((l) => ({ from: time(l.from), to: l.to === undefined ? Infinity : time(l.to), x: l.x ?? home[0] + (l.dx || 0), y: l.y ?? home[1] + (l.dy || 0) }));
const nudge = level === 'none' ? 0 : (camCfg.nudge ?? 0.12) * strength;
const w = (camCfg.spring ?? 2.6) * pace;

const smooth = (a) => a * a * a * (a * (a * 6 - 15) + 10);
function zoomAt(t) {
	if (t <= zoomKeys[0][0]) return zoomKeys[0][1];
	for (let i = 1; i < zoomKeys.length; i++) {
		const [t0, z0] = zoomKeys[i - 1], [t1, z1] = zoomKeys[i];
		if (t <= t1) return z0 + (z1 - z0) * smooth((t - t0) / Math.max(1e-6, t1 - t0));
	}
	return zoomKeys[zoomKeys.length - 1][1];
}

// Camera center: a critically damped spring after its target (the home point, nudged by the
// pointer, or a `look` spot), so it never stops and never snaps.
const cam = [];
let cx = home[0], cy = home[1], vx = 0, vy = 0;
for (let i = 0; i < N; i++) {
	const t = i / FPS, p = rec.pointer[Math.min(i, rec.pointer.length - 1)];
	const look = looks.find((l) => t >= l.from && t < l.to);
	let tx = home[0], ty = home[1];
	if (look) { tx = look.x; ty = look.y; } else if (p) { tx += (p[0] - home[0]) * nudge; ty += (p[1] - home[1]) * nudge; }
	vx += (w * w * (tx - cx) - 2 * w * vx) / FPS; vy += (w * w * (ty - cy) - 2 * w * vy) / FPS;
	cx += vx / FPS; cy += vy / FPS;
	const z = zoomAt(t);
	cam.push([+(SW / 2 - cx * z).toFixed(2), +(SH / 2 - cy * z).toFixed(2), +z.toFixed(4)]);
}
// Pointer per frame: [x, y, kind, down, opacity]. It fades out after ~1 s without moving
// (typing, reading) and comes back on the next move.
const pointer = [];
if (cfg.cursor !== false) {
	let still = 0, prev = null;
	for (const p of rec.pointer.slice(0, N)) {
		if (!p) { pointer.push(null); prev = null; continue; }
		still = prev && prev[0] === p[0] && prev[1] === p[1] && !p[3] ? still + 1 / FPS : 0;
		prev = p;
		const a = 1 - Math.min(1, Math.max(0, (still - 0.9) / 0.35));
		pointer.push([p[0], p[1], Math.max(0, KINDS.indexOf(p[2])), p[3], +a.toFixed(3)]);
	}
}

// --- composition -------------------------------------------------------------------------

const dir = path.join(path.dirname(out), `.build-${path.basename(out, '.mp4')}`);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
fs.copyFileSync(path.join(recDir, 'component.webm'), path.join(dir, 'assets/component.webm'));
fs.copyFileSync(path.join(SCENES, 'node_modules/gsap/dist/gsap.min.js'), path.join(dir, 'assets/gsap.min.js'));
fs.copyFileSync(path.join(SCENES, 'backgrounds.js'), path.join(dir, 'assets/backgrounds.js'));
let sprites = '';
if (pointer.length) {
	if (!fs.existsSync(path.join(CURSORS, 'hotspots.json'))) throw new Error(`no cursor set in ${CURSORS}; run src/screenstudio-cursors.py, or set "cursor": false`);
	const hot = JSON.parse(fs.readFileSync(path.join(CURSORS, 'hotspots.json'), 'utf8'));
	const SPRITE = 33; // recording px for the 768 px sprite: a ~20 px macOS arrow
	sprites = KINDS.map((k) => {
		fs.copyFileSync(path.join(CURSORS, `${k}.png`), path.join(dir, `assets/${k}.png`));
		const [hx, hy] = hot[k];
		return `<img class="cur" src="assets/${k}.png" style="width:${SPRITE}px;margin-left:${-(hx / 768) * SPRITE}px;margin-top:${-(hy / 768) * SPRITE}px">`;
	}).join('');
}
const [RW, RH] = rec.size;

fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html><head><meta charset="UTF-8">
<meta name="viewport" content="width=${SW}, height=${SH}">
<script src="assets/gsap.min.js"></script><script src="assets/backgrounds.js"></script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${SW}px;height:${SH}px;overflow:hidden;background:#000}
#root{position:relative;width:100%;height:100%;overflow:hidden}
#bg{position:absolute;inset:0;width:${SW}px;height:${SH}px}
#cam{position:absolute;left:0;top:0;width:${RW}px;height:${RH}px;transform-origin:0 0}
#comp{position:absolute;inset:0;filter:var(--shadow)}
#comp video{display:block;width:${RW}px;height:${RH}px}
#pointer{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.cur{position:absolute;left:0;top:0;display:none}
</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${dur.toFixed(3)}" data-width="${SW}" data-height="${SH}">
<canvas id="bg" width="${SW * 2}" height="${SH * 2}"></canvas>
<div id="cam"><div id="comp"><video class="clip" data-start="0" data-duration="${dur.toFixed(3)}" src="assets/component.webm" muted playsinline></video></div>
<div id="pointer">${sprites}</div></div>
</div>
<script>
const CAM = ${JSON.stringify(cam)};
const PTR = ${JSON.stringify(pointer)};
const camEl = document.getElementById('cam'), ptr = document.getElementById('pointer');
const imgs = [...document.querySelectorAll('.cur')];
const bg = document.getElementById('bg');
const draw = Backdrops.create(${JSON.stringify(backdrop)}, bg.getContext('2d'), bg.width, bg.height, ${JSON.stringify(cfg.palette || {})});
document.getElementById('comp').style.setProperty('--shadow', Backdrops.shadow(${JSON.stringify(backdrop)}));
let last = -1;
function apply(i) {
  i = Math.max(0, Math.min(CAM.length - 1, Math.round(i)));
  if (i === last) return; last = i;
  const [x, y, z] = CAM[i];
  camEl.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')';
  draw(i / ${FPS}, x * 2, y * 2);
  const p = PTR[i];
  imgs.forEach((im, j) => { im.style.display = p && j === p[2] ? 'block' : 'none'; });
  if (p) { ptr.style.transform = 'translate(' + p[0] + 'px,' + p[1] + 'px) scale(' + (p[3] ? 0.86 : 1) + ')'; ptr.style.opacity = p[4]; }
}
const state = { i: 0 };
const tl = gsap.timeline({ paused: true });
tl.to(state, { i: CAM.length - 1, duration: ${dur.toFixed(3)}, ease: 'none', onUpdate: () => apply(state.i) }, 0);
apply(0);
window.__timelines = window.__timelines || {};
window.__timelines.main = tl;
</script></body></html>
`);

const t0 = Date.now();
const r = spawnSync(path.join(SCENES, 'node_modules/.bin/hyperframes'),
	['render', dir, '--output', out, '--fps', String(FPS), '--quality', opt('quality', 'high')],
	{ stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' } });
if (r.status !== 0) { console.error(r.stdout.toString().slice(-2000)); process.exit(1); }
fs.rmSync(dir, { recursive: true, force: true });
console.log(`rendered ${out} (${SW}x${SH}, ${backdrop}, zoom ${level}, ${dur.toFixed(1)}s) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
