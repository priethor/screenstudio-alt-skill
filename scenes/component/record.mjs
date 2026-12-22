#!/usr/bin/env node
// Record one UI component of a live app, isolated: everything else is hidden and the page
// background is transparent, so the clip (VP9 with alpha) can float on any backdrop.
//
//   node scenes/component/record.mjs recipe.mjs --out DIR [--state state.json]
//        [--viewport 1280x1000] [--scale 2]
//
// recipe.mjs default-exports `async (api) => {}`. Typical shape:
//   await api.page.goto(url); ...wait for the app...
//   await api.isolate({ show: ['.my-dialog', '.components-popover'], card: { selector: '.my-dialog' } });
//   await api.record(api.page.locator('.my-dialog'), { grow: { bottom: 300 } }); // starts capturing
//   await api.travel(locator); await api.click(); await api.type('meet'); api.mark('typed'); ...
// The script ends the recording when the recipe returns.
import { chromium } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { boxOf, regionOf } from '../lib.mjs';

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? fallback : argv[i + 1];
};
const recipeFile = argv[0];
const out = opt('out') && path.resolve(opt('out'));
if (!recipeFile || !out) {
	console.error('usage: record.mjs recipe.mjs --out DIR [--state state.json] [--viewport 1280x1000] [--scale 2]');
	process.exit(2);
}
const [VW, VH] = opt('viewport', '1280x1000').split('x').map(Number);
const FPS = 60;
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const browser = await chromium.launch();
const ctx = await browser.newContext({
	viewport: { width: VW, height: VH },
	deviceScaleFactor: Number(opt('scale', 2)),
	storageState: opt('state'),
	timezoneId: 'UTC',
});
const page = await ctx.newPage();

// --- isolation ---------------------------------------------------------------------------

const ring = '0 0 0 1px rgba(0,0,0,.07)';
function isolationCss({ show = [], hide = [], card, frame }) {
	const visible = [...show, ...(frame ? [`iframe[name="${frame.name}"]`] : [])];
	return [
		':root{color-scheme:normal!important} html,body{background:transparent!important}',
		'body *{visibility:hidden!important}',
		`${visible.flatMap((s) => [s, `${s} *`]).join(',')}{visibility:visible!important}`,
		'.components-modal__screen-overlay{background:transparent!important;backdrop-filter:none!important}',
		frame ? `iframe[name="${frame.name}"]{background:transparent!important;color-scheme:normal!important}` : '',
		hide.length ? `${hide.join(',')}{display:none!important}` : '',
		card ? `${card.selector}{border-radius:${card.radius ?? 18}px!important;overflow:hidden!important;box-shadow:${ring}!important}` : '',
	].join('\n');
}

// Inside an editor iframe: keep only some children of `root` and dress `root` as a card that
// grows with its content.
function frameCss({ root = '.is-root-container', show = [], hide = [], card = {} }) {
	const keep = show.map((s) => `:not(${s})`).join('');
	return [
		':root{color-scheme:normal!important} html,body,.editor-styles-wrapper{background:transparent!important}',
		show.length ? `${root}>*${keep}{display:none!important}` : '',
		hide.length ? `${hide.join(',')}{display:none!important}` : '',
		`${root}{width:${card.width ?? 720}px!important;box-sizing:border-box;margin:${card.top ?? 40}px auto 0!important;background:${card.background ?? '#fff'};border-radius:${card.radius ?? 22}px;padding:${card.padding ?? '30px 40px 24px'}!important;box-shadow:${ring}}`,
		`${root}>*{margin-left:0!important;margin-right:0!important;max-width:100%!important}`,
		'.block-editor-block-list__block.is-selected:after,.block-editor-block-list__block:focus:after{display:none!important}',
		'*{caret-color:transparent!important}',
	].join('\n');
}

async function isolate(spec) {
	await page.addStyleTag({ content: isolationCss(spec) });
	if (spec.frame) {
		const f = page.frame({ name: spec.frame.name });
		if (!f) throw new Error(`no frame named ${spec.frame.name}`);
		await f.addStyleTag({ content: frameCss(spec.frame) });
	}
	await page.waitForTimeout(300);
}

// --- recording ---------------------------------------------------------------------------

let region = null, target = null, t0 = 0, grabbing = false, grab = null;
const frames = [];
const events = [];
const marks = {};
let mx = -1, my = -1, kind = 'default', down = false, hidden = true;
const now = () => Date.now() / 1000 - t0;

// `grow` adds room on some sides for things that open outside the target (menus, popovers).
async function record(targetLocator, { pad = 14, grow = {} } = {}) {
	const tb = await boxOf(targetLocator);
	const g = { top: 0, right: 0, bottom: 0, left: 0, ...grow };
	region = await regionOf({ x: tb.x - g.left, y: tb.y - g.top, width: tb.width + g.left + g.right, height: tb.height + g.top + g.bottom }, pad, { width: VW, height: VH });
	target = { x: tb.x - region.x, y: tb.y - region.y, width: tb.width, height: tb.height };
	t0 = Date.now() / 1000;
	grabbing = true;
	grab = (async () => {
		while (grabbing) {
			const a = Date.now() / 1000;
			const data = await page.screenshot({ type: 'png', omitBackground: true, clip: region });
			frames.push({ t: (a + Date.now() / 1000) / 2 - t0, data });
		}
	})();
	log();
}

function log() {
	events.push({ t: now(), x: mx, y: my, kind, down, hidden });
}

async function cursorKind() {
	return page.evaluate(([x, y]) => {
		let doc = document, ox = 0, oy = 0, el = doc.elementFromPoint(x, y);
		while (el && el.tagName === 'IFRAME') {
			const r = el.getBoundingClientRect(); ox += r.left; oy += r.top;
			doc = el.contentDocument; el = doc && doc.elementFromPoint(x - ox, y - oy);
		}
		if (!el) return 'default';
		const c = getComputedStyle(el).cursor;
		if (c !== 'auto') return c;
		return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? 'text' : 'default';
	}, [mx, my]).catch(() => 'default');
}

const rest = (s) => page.waitForTimeout(s * 1000);

// Move the pointer along an eased path. `to` is a locator (its center, or `at: [fx, fy]`
// fractions of its box) or {x, y} in page px. The pointer shows up on its first move.
async function travel(to, { s = 0.9, at = [0.5, 0.5] } = {}) {
	const b = typeof to.boundingBox === 'function' ? await boxOf(to) : null;
	const x = b ? b.x + b.width * at[0] : to.x, y = b ? b.y + b.height * at[1] : to.y;
	if (hidden) {
		// Enter from below the component.
		mx = x + 60; my = region.y + region.height + 40; hidden = false;
	}
	const sx = mx, sy = my, start = Date.now();
	let lastKind = 0;
	for (;;) {
		const a = Math.min(1, (Date.now() - start) / (s * 1000));
		const k = a < 0.5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2;
		mx = sx + (x - sx) * k; my = sy + (y - sy) * k;
		await page.mouse.move(mx, my);
		if (a === 1 || Date.now() - lastKind > 100) { kind = await cursorKind(); lastKind = Date.now(); }
		log();
		if (a === 1) break;
		await page.waitForTimeout(8);
	}
}

async function click() {
	down = true; log();
	await page.mouse.down();
	await page.waitForTimeout(70);
	await page.mouse.up();
	down = false; log();
	await rest(0.12);
	kind = await cursorKind(); log();
}

async function type(text, delay = 0.13) {
	for (const ch of text) { await page.keyboard.type(ch); await rest(delay); }
}

async function press(key) { await page.keyboard.press(key); }

function hidePointer() { hidden = true; log(); }

// A mark names a moment for the camera and, unless `compare: false`, a state whose still is
// compared with the last recording. Put state marks after the UI has settled (results shown).
const noCompare = new Set();
function mark(name, { compare = true } = {}) { marks[name] = now(); if (!compare) noCompare.add(name); }

const api = {
	page, ctx, frame: (name) => page.frameLocator(`iframe[name="${name}"]`).first(),
	isolate, record, travel, click, type, press, rest, hidePointer, mark, boxOf,
};

try {
	const recipe = (await import(pathToFileURL(path.resolve(recipeFile)).href)).default;
	await recipe(api);
	if (!region) throw new Error('the recipe never called api.record()');
	await rest(0.3);
	grabbing = false;
	await grab;
} finally {
	await browser.close();
}

// --- output: frames on a steady 60 fps clock -----------------------------------------------

// The last recording's state stills, kept to tell what changed in this one.
const marksDir = path.join(out, 'marks'), prevDir = path.join(out, 'marks.prev');
fs.rmSync(prevDir, { recursive: true, force: true });
if (fs.existsSync(marksDir)) fs.renameSync(marksDir, prevDir);

const dir = path.join(out, 'frames');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const end = frames[frames.length - 1].t;
const list = frames.map((f, i) => {
	const file = path.join(dir, `f${String(i).padStart(5, '0')}.png`);
	fs.writeFileSync(file, f.data);
	const next = i + 1 < frames.length ? frames[i + 1].t : end + 1 / FPS;
	return `file '${file}'\nduration ${Math.max(0.001, next - f.t).toFixed(4)}`;
});
const listFile = path.join(out, 'frames.txt');
fs.writeFileSync(listFile, list.join('\n'));
const N = Math.round(end * FPS);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-r', String(FPS),
	'-frames:v', String(N), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '16', '-auto-alt-ref', '0',
	path.join(out, 'component.webm')]);

// Pointer per output frame, in region px; null while hidden.
const pointer = [];
let ei = 0, cur = events[0];
for (let i = 0; i < N; i++) {
	while (ei < events.length && events[ei].t <= i / FPS) cur = events[ei++];
	pointer.push(cur.hidden ? null : [+(cur.x - region.x).toFixed(1), +(cur.y - region.y).toFixed(1), cur.kind, cur.down ? 1 : 0]);
}
fs.writeFileSync(path.join(out, 'component.json'), JSON.stringify({
	size: [region.width, region.height], fps: FPS, duration: N / FPS, target, marks, pointer,
}));
// One still per mark: the screen 0.6 s after it (or just before the next mark), once the state
// it names has settled. Compared with the previous recording's stills, it says which states
// changed.
fs.mkdirSync(marksDir, { recursive: true });
const order = Object.entries(marks).sort((a, b) => a[1] - b[1]);
for (const [k, [name, at]] of order.entries()) {
	if (noCompare.has(name)) continue;
	const until = Math.min(at + 0.6, (k + 1 < order.length ? order[k + 1][1] : end) - 0.05);
	const still = [...frames].reverse().find((f) => f.t <= until && f.t >= at) || frames.find((f) => f.t >= at);
	if (still) fs.writeFileSync(path.join(marksDir, `${name}.png`), still.data);
}
if (fs.existsSync(prevDir)) {
	const r = spawnSync('python3', [path.join(SKILL, 'src/compare-states.py'), prevDir, marksDir], { encoding: 'utf8' });
	process.stdout.write(r.stdout || r.stderr);
}
console.log(`recorded ${frames.length} frames over ${end.toFixed(1)}s (${(frames.length / end).toFixed(0)} fps) → ${out}`);
