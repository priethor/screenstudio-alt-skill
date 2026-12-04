#!/usr/bin/env node
// Capture single UI elements from a live app as layers for scenes mode.
//
//   node scenes/capture-element.mjs steps.mjs --out DIR [--url URL] [--state state.json]
//        [--scale 2] [--viewport 1920x1080] [--css "selector{...}"]
//
// steps.mjs default-exports an async function that drives the page and calls the helpers
// (a target is a locator, an array of locators for their union, or a page box):
//   shot(target, name, opts)        -> DIR/name.png, the element only, once it stops changing
//   clip(target, name, action, o)   -> DIR/name.webm (VP9 with alpha) of the element while
//                                      `action` runs, plus DIR/name.png with its last frame
//   frame(selector)                 -> frameLocator for same-origin iframes (editor canvas)
//   css(text)                       -> injects CSS into the page and every frame
// Options for shot/clip: pad (px around the element), transparent (drop the page background,
// needs the element's ancestors to be transparent too), fps (clip only, default 30).
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? fallback : argv[i + 1];
};
const stepsFile = argv[0];
const out = opt('out');
if (!stepsFile || !out) {
	console.error('usage: capture-element.mjs steps.mjs --out DIR [--url URL] [--state state.json] [--scale 2] [--viewport WxH] [--css CSS]');
	process.exit(2);
}
fs.mkdirSync(out, { recursive: true });
const [vw, vh] = opt('viewport', '1920x1080').split('x').map(Number);
const scale = Number(opt('scale', 2));

const browser = await chromium.launch();
const ctx = await browser.newContext({
	viewport: { width: vw, height: vh },
	deviceScaleFactor: scale,
	storageState: opt('state'),
	timezoneId: 'UTC',
});
const page = await ctx.newPage();

const injected = [];
async function applyCss(target) {
	for (const text of injected) await target.addStyleTag({ content: text }).catch(() => {});
}
page.on('framenavigated', (f) => applyCss(f));
async function css(text) {
	injected.push(text);
	for (const f of page.frames()) await applyCss(f);
}
if (opt('css')) await css(opt('css'));

const frame = (selector) => page.frameLocator(selector).first();

// A target is a locator, an array of locators (their union) or a page box {x, y, width, height}.
async function boxOf(target) {
	if (Array.isArray(target)) {
		const boxes = await Promise.all(target.map(boxOf));
		const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
		const r = Math.max(...boxes.map((b) => b.x + b.width)), btm = Math.max(...boxes.map((b) => b.y + b.height));
		return { x, y, width: r - x, height: btm - y };
	}
	if (typeof target.boundingBox !== 'function') return target;
	await target.waitFor();
	return target.boundingBox();
}

async function regionOf(target, pad = 0) {
	const b = await boxOf(target);
	return {
		x: Math.max(0, b.x - pad),
		y: Math.max(0, b.y - pad),
		width: Math.min(vw, b.width + pad * 2),
		height: Math.min(vh, b.height + pad * 2),
	};
}

// Two identical screenshots in a row: transient states (popovers opening, hover fades,
// notices) never end up in a layer.
async function stableShot(clip, transparent, timeout = 4000) {
	const until = Date.now() + timeout;
	let prev = await page.screenshot({ clip, omitBackground: transparent });
	for (;;) {
		await page.waitForTimeout(120);
		const next = await page.screenshot({ clip, omitBackground: transparent });
		if (next.equals(prev) || Date.now() > until) return next;
		prev = next;
	}
}

async function shot(locator, name, { pad = 0, transparent = false } = {}) {
	const clip = await regionOf(locator, pad);
	const file = path.join(out, `${name}.png`);
	fs.writeFileSync(file, await stableShot(clip, transparent));
	console.log('shot', file, `${Math.round(clip.width)}x${Math.round(clip.height)}`);
	return file;
}

async function clip(locator, name, action, { pad = 0, transparent = false, fps = 30, tail = 400 } = {}) {
	const region = await regionOf(locator, pad);
	const dir = path.join(out, `${name}.frames`);
	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(dir);
	const frames = [];
	let running = true;
	const t0 = Date.now();
	const grab = (async () => {
		while (running) {
			const t = Date.now() - t0;
			const buf = await page.screenshot({ clip: region, omitBackground: transparent });
			const f = path.join(dir, `f${String(frames.length).padStart(5, '0')}.png`);
			fs.writeFileSync(f, buf);
			frames.push({ f, t });
		}
	})();
	await action();
	await page.waitForTimeout(tail);
	running = false;
	await grab;
	// Screenshots arrive at an uneven pace; a concat list with real durations keeps the
	// clip in wall-clock time, then -r resamples it to a steady fps.
	const list = frames.map((fr, i) => {
		const next = frames[i + 1] ? frames[i + 1].t : fr.t + 1000 / fps;
		return `file '${fr.f}'\nduration ${((next - fr.t) / 1000).toFixed(4)}`;
	});
	list.push(`file '${frames[frames.length - 1].f}'`);
	const listFile = path.join(dir, 'list.txt');
	fs.writeFileSync(listFile, list.join('\n'));
	const webm = path.join(out, `${name}.webm`);
	const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
		'-r', String(fps), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '18',
		'-auto-alt-ref', '0', webm]);
	if (r.status !== 0) throw new Error(r.stderr.toString());
	fs.copyFileSync(frames[frames.length - 1].f, path.join(out, `${name}.png`));
	console.log('clip', webm, `${frames.length} frames over ${((Date.now() - t0) / 1000).toFixed(1)}s`);
	return webm;
}

try {
	if (opt('url')) await page.goto(opt('url'), { waitUntil: 'load' });
	const steps = (await import(pathToFileURL(path.resolve(stepsFile)).href)).default;
	await steps({ page, ctx, shot, clip, frame, css, boxOf });
} finally {
	await browser.close();
}
