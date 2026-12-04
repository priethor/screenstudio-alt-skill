#!/usr/bin/env node
// Scenes mode: turn a scene script (JSON) into a HyperFrames composition per format and
// render it.
//
//   node scenes/build.mjs script.json [--format 16x9|9x16|all] [--out DIR] [--fps 60]
//        [--quality draft|standard|high] [--no-render]
//
// Paths in the script are relative to the script's folder; `~` expands to $HOME.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OVERLAP = 0.15;
const FORMATS = { '16x9': [1920, 1080], '9x16': [1080, 1920] };
const ANCHORS = {
	center: [0.5, 0.5], left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1],
	'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1],
};

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? fallback : argv[i + 1];
};
const scriptFile = argv[0];
if (!scriptFile) {
	console.error('usage: build.mjs script.json [--format 16x9|9x16|all] [--out DIR] [--fps 60] [--quality high] [--no-render]');
	process.exit(2);
}
const script = JSON.parse(fs.readFileSync(scriptFile, 'utf8'));
const base = path.dirname(path.resolve(scriptFile));
const outDir = path.resolve(opt('out', path.join(base, 'out')));
const fps = Number(opt('fps', script.fps || 60));
const quality = opt('quality', 'high');
const formats = opt('format', 'all') === 'all' ? Object.keys(FORMATS) : [opt('format')];

const resolvePath = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : path.resolve(base, p));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n) => Math.round(n * 1000) / 1000;

const dimsCache = new Map();
function mediaSize(file) {
	if (!dimsCache.has(file)) {
		const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]);
		if (r.status !== 0) throw new Error(`can't read ${file}`);
		const [w, h] = r.stdout.toString().trim().split(',').map(Number);
		dimsCache.set(file, { w, h });
	}
	return dimsCache.get(file);
}

// --- timing ------------------------------------------------------------------------------

function timeline(scenes) {
	let t = 0;
	const byId = {};
	const out = scenes.map((s, i) => {
		const sc = { ...s, index: i, t0: t, t1: t + s.dur };
		t += s.dur;
		if (s.id) byId[s.id] = sc;
		return sc;
	});
	return { scenes: out, byId, total: t };
}

// --- one format ----------------------------------------------------------------------------

function buildFormat(fmt) {
	const [W, H] = FORMATS[fmt];
	const brand = script.brand || {};
	const dir = path.join(outDir, `build-${fmt}`);
	fs.rmSync(dir, { recursive: true, force: true });
	fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });

	const assets = new Map();
	const asset = (p) => {
		const abs = resolvePath(p);
		if (!assets.has(abs)) {
			const name = `${assets.size}-${path.basename(abs)}`;
			fs.copyFileSync(abs, path.join(dir, 'assets', name));
			assets.set(abs, `assets/${name}`);
		}
		return assets.get(abs);
	};

	const { scenes, byId, total } = timeline(script.scenes);
	const css = [];
	const body = [];
	const js = [];
	let seq = 0;

	const fonts = [brand.display, ...(brand.fonts || [])].filter(Boolean);
	for (const f of fonts) css.push(`@font-face{font-family:"${f.family}";src:url(${asset(f.src)})}`);
	const display = brand.display ? `"${brand.display.family}", serif` : 'serif';
	const ui = brand.ui || '-apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif';
	const ink = brand.ink || '#ffffff';
	const accent = brand.accent || '#5b8cff';
	const accent2 = brand.accent2 || accent;

	const atFor = (p, at) => {
		const a = at && at[fmt];
		if (!a) throw new Error(`piece ${p.id || p.type} has no position for ${fmt}`);
		return a;
	};

	// Position: x/y are fractions of the frame (or of the parent piece with `on`), anchored
	// at `anchor`; w is a fraction of the frame (or parent) width.
	function place(p, a, parentBox) {
		const box = parentBox || { w: W, h: H };
		const [ax, ay] = ANCHORS[a.anchor || 'center'];
		return { left: a.x * box.w, top: a.y * box.h, width: a.w ? a.w * box.w : null, ax, ay };
	}

	const geom = {};

	function timesOf(p, sc) {
		// Pieces after the first scene start a little early, so they overlap the previous exit.
		const start = sc.t0 + (p.in || 0) - (sc.index > 0 ? OVERLAP : 0);
		const endScene = p.until ? byId[p.until] : sc;
		if (!endScene) throw new Error(`piece ${p.id} waits for unknown scene ${p.until}`);
		const isLast = endScene.index === scenes.length - 1;
		return { start, end: endScene.t1, endScene, isLast };
	}

	function open(id, cls, g, style = '') {
		const w = g.width != null ? `width:${num(g.width)}px;` : '';
		return `<div id="${id}" class="piece ${cls}" style="${esc(`left:${num(g.left)}px;top:${num(g.top)}px;${w}${style}`)}">`;
	}

	function lifecycle(p, sel, g, tm, enterKind, enterDur) {
		js.push(`gsap.set(${JSON.stringify(sel)}, { xPercent: ${-g.ax * 100}, yPercent: ${-g.ay * 100}, autoAlpha: 0 });`);
		js.push(`H.enter(tl, ${JSON.stringify(sel)}, ${JSON.stringify(enterKind)}, ${num(tm.start)}, ${enterDur || 0.7});`);
		for (const m of p.move || []) {
			const to = place(p, m.at[fmt] || atFor(p, m.at), p.on ? geom[p.on] : null);
			const s = to.width && g.width ? to.width / g.width : 1;
			js.push(`H.move(tl, ${JSON.stringify(sel)}, ${num(tm.start - (p.in || 0) + m.in)}, ${m.dur || 0.8}, ${num(to.left - g.left)}, ${num(to.top - g.top)}, ${num(m.scale || s)});`);
		}
		if (!tm.isLast) {
			const kind = p.exit || tm.endScene.transition || 'blur';
			const d = kind === 'cut' ? 0 : 0.4;
			js.push(`H.exit(tl, ${JSON.stringify(sel)}, ${JSON.stringify(kind)}, ${num(tm.end - d)}, ${d});`);
		}
	}

	const words = (text, cls) => text.split(/(\*[^*]+\*)/).filter(Boolean).flatMap((chunk) => {
		const hot = chunk.startsWith('*');
		return chunk.replace(/\*/g, '').split(/\s+/).filter(Boolean)
			.map((w) => `<span class="${cls}${hot ? ' hot' : ''}">${esc(w)}</span>`);
	}).join(' ');

	const builders = {
		headline(p, g, tm, sel) {
			const a = atFor(p, p.at);
			const align = a.align || (g.ax === 0 ? 'left' : g.ax === 1 ? 'right' : 'center');
			const lines = p.lines.map((l, i) => `<div class="line" data-line="${i}">${words(l, `w w${i}`)}</div>`).join('');
			body.push(`${open(sel.slice(1), 'headline', g, `font-size:${a.size || 120}px;text-align:${align};`)}${lines}</div>`);
			lifecycle(p, sel, g, tm, 'none');
			js.push(`gsap.set(${JSON.stringify(sel + ' .w')}, { autoAlpha: 0 });`);
			p.lines.forEach((_, i) => {
				const at = tm.start + (p.lineAt ? p.lineAt[i] : i * 0.7);
				js.push(`H.words(tl, ${JSON.stringify(`${sel} .w${i}`)}, ${num(at)}, ${p.stagger || 0.09});`);
			});
		},

		float(p, g, tm, sel) {
			const states = p.states || [{ src: p.src, in: 0 }];
			const first = mediaSize(resolvePath(states[0].src));
			// crop: fractions of the source to hide on each side; the rest fills the piece.
			const crop = { top: 0, right: 0, bottom: 0, left: 0, ...p.crop };
			const fullW = g.width / (1 - crop.left - crop.right);
			const fullH = fullW * first.h / first.w;
			const height = fullH * (1 - crop.top - crop.bottom);
			geom[p.id] = { w: g.width, h: height };
			const inner = states.map((s, i) => {
				const src = asset(s.src);
				const media = /\.(webm|mp4|mov)$/i.test(s.src)
					? `<video class="clip" data-start="${num(tm.start + (s.in || 0))}" data-duration="${num(tm.end - tm.start - (s.in || 0))}" src="${src}" muted playsinline></video>`
					: `<img src="${src}">`;
				return `<div class="state s${i}" style="left:${num(-crop.left * fullW)}px;top:${num(-crop.top * fullH)}px;width:${num(fullW)}px">${media}</div>`;
			}).join('');
			const radius = p.radius != null ? p.radius : 18;
			const bg = p.bg || '#ffffff';
			body.push(`${open(sel.slice(1), 'float', g, `height:${num(height)}px;border-radius:${radius}px;background:${bg};${p.shadow === false ? 'box-shadow:none;' : ''}`)}${inner}<!--children:${p.id}--></div>`);
			if (states.length > 1) {
				js.push(`gsap.set(${JSON.stringify(states.slice(1).map((_, i) => `${sel} .s${i + 1}`).join(','))}, { autoAlpha: 0 });`);
				js.push(`H.states(tl, ${JSON.stringify(states.map((_, i) => `${sel} .s${i}`))}, ${JSON.stringify(states.map((s) => num(tm.start + (s.in || 0))))}, ${p.fade != null ? p.fade : 0.25});`);
			}
			lifecycle(p, sel, g, tm, p.enter || 'rise', p.enterDur);
		},

		type(p, g, tm, sel) {
			const a = atFor(p, p.at);
			const style = `font:${a.size || p.size || 40}px/1.2 ${p.font ? `"${p.font}"` : ui};color:${p.color || ink};`;
			body.push(`${open(sel.slice(1), 'type', g, style)}<span class="tw-text"></span><span class="tw-caret"></span></div>`);
			lifecycle(p, sel, g, tm, p.enter || 'fade', 0.3);
			js.push(`H.type(tl, ${JSON.stringify(sel)}, ${JSON.stringify(p.text)}, ${num(tm.start + (p.typeAt || 0.2))}, ${p.cps || 12});`);
		},

		value(p, g, tm, sel) {
			const a = atFor(p, p.at);
			const style = `font:${p.weight || 500} ${a.size || p.size || 32}px/1.2 ${p.font ? `"${p.font}"` : ui};color:${p.color || ink};${p.bg ? `background:${p.bg};padding:.2em .6em;border-radius:999px;` : ''}`;
			const vals = p.values.map((v) => `<span class="val">${esc(v)}</span>`).join('');
			body.push(`${open(sel.slice(1), 'value', g, style)}${vals}</div>`);
			js.push(`gsap.set(${JSON.stringify(`${sel} .val:not(:first-child)`)}, { autoAlpha: 0 });`);
			js.push(`H.values(tl, ${JSON.stringify(sel)}, ${JSON.stringify(p.times.map((t, i) => (i === 0 ? 0 : num(tm.start + t))))});`);
			lifecycle(p, sel, g, tm, p.enter || 'fade', 0.4);
		},

		rails(p, g, tm, sel) {
			const a = atFor(p, p.at);
			const cardW = (a.card || 0.25) * W;
			const dirCls = a.dir === 'column' ? 'col' : 'row';
			let cardN = 0;
			const card = (src, extra = '') => {
				const id = `${sel.slice(1)}-c${cardN++}`;
				return { id, html: `<div id="${id}" class="card" data-src="${esc(src)}" style="width:${num(cardW)}px"${extra}><img src="${asset(src)}"><div class="ring"></div></div>` };
			};
			const drops = [];
			const lanes = p.lanes.map((lane, li) => {
				const cards = (lane.cards || []).map((src) => card(src).html).join('');
				const dropped = (p.drops || []).filter((d) => d.lane === li).map((d) => {
					const c = card(d.src);
					drops.push({ ...d, id: c.id });
					return c.html;
				}).join('');
				const icon = lane.icon ? `<span class="icon">${lane.icon.endsWith('.png') || lane.icon.endsWith('.svg') ? `<img src="${asset(lane.icon)}">` : esc(lane.icon)}</span>` : '';
				return `<div class="lane" id="${sel.slice(1)}-l${li}"><div class="label">${icon}${esc(lane.label)}</div><div class="cards">${cards}${dropped}</div></div>`;
			}).join('');
			body.push(`${open(sel.slice(1), `rails ${dirCls}`, { ...g, width: null }, `gap:${a.gap || 48}px;font-size:${a.label || 34}px;`)}${lanes}</div>`);
			lifecycle(p, sel, g, tm, 'none');
			p.lanes.forEach((_, li) => {
				js.push(`H.enter(tl, ${JSON.stringify(`#${sel.slice(1)}-l${li} .label`)}, 'fade', ${num(tm.start + li * 0.15)}, 0.6);`);
				js.push(`gsap.set(${JSON.stringify(`#${sel.slice(1)}-l${li} .card`)}, { autoAlpha: 0 });`);
				js.push(`tl.fromTo(${JSON.stringify(`#${sel.slice(1)}-l${li} .cards > .card:not(.dropped)`)}, { autoAlpha: 0, y: 30, filter: 'blur(8px)' }, { autoAlpha: 1, y: 0, filter: 'blur(0px)', duration: 0.55, stagger: 0.1, ease: 'power3.out' }, ${num(tm.start + 0.2 + li * 0.15)});`);
			});
			for (const d of drops) {
				js.push(`document.getElementById(${JSON.stringify(d.id)}).classList.add('dropped');`);
				js.push(`H.enter(tl, ${JSON.stringify(`#${d.id}`)}, 'drop', ${num(tm.start + d.in)}, 0.7);`);
			}
			for (const gl of p.glow || []) {
				const rings = [].concat(gl.src).map((src) => `${sel} .card[data-src="${src}"] .ring`).join(',');
				js.push(`H.glow(tl, ${JSON.stringify(rings)}, ${num(tm.start + gl.in)}, ${gl.dur || 1.2});`);
			}
		},

		endcard(p, g, tm, sel) {
			const a = atFor(p, p.at);
			const logo = p.logo ? `<img class="logo" src="${asset(p.logo)}" style="width:${a.logo || 160}px">` : '';
			const title = p.title ? `<div class="title" style="font-size:${a.size || 110}px">${words(p.title, 'w')}</div>` : '';
			const url = p.url ? `<div class="url" style="font-size:${a.url || 34}px">${esc(p.url)}</div>` : '';
			body.push(`${open(sel.slice(1), 'endcard', g)}${logo}${title}${url}</div>`);
			lifecycle(p, sel, g, tm, 'none');
			js.push(`gsap.set(${JSON.stringify(`${sel} .logo, ${sel} .w, ${sel} .url`)}, { autoAlpha: 0 });`);
			js.push(`H.enter(tl, ${JSON.stringify(`${sel} .logo`)}, 'pop', ${num(tm.start)}, 0.8);`);
			js.push(`H.words(tl, ${JSON.stringify(`${sel} .w`)}, ${num(tm.start + 0.35)}, 0.08);`);
			js.push(`H.enter(tl, ${JSON.stringify(`${sel} .url`)}, 'rise', ${num(tm.start + 0.9)}, 0.6);`);
		},
	};

	for (const sc of scenes) {
		for (const p of sc.pieces || []) {
			p.id = p.id || `p${seq++}`;
			const build = builders[p.type];
			if (!build) throw new Error(`unknown piece type ${p.type}`);
			const parentBox = p.on ? geom[p.on] : null;
			if (p.on && !parentBox) throw new Error(`piece ${p.id} sits on ${p.on}, which must come first`);
			const g = place(p, atFor(p, p.at), parentBox);
			const tm = timesOf(p, sc);
			const sel = `#${p.id}`;
			const before = body.length;
			build(p, g, tm, sel);
			if (p.on) {
				// Move the child's markup inside its parent so it shares the parent's motion.
				const html = body.splice(before).join('');
				const i = body.findIndex((b) => b.includes(`<!--children:${p.on}-->`));
				body[i] = body[i].replace(`<!--children:${p.on}-->`, `${html}<!--children:${p.on}-->`);
			}
		}
	}

	if (brand.mark) {
		const m = brand.mark;
		const until = m.until ? byId[m.until].t1 : total;
		body.push(`<img id="mark" class="piece" src="${asset(m.src)}" style="left:${m.margin || 56}px;top:${m.margin || 56}px;width:${m.size || 56}px">`);
		js.push(`gsap.set('#mark', { autoAlpha: 0 });`);
		js.push(`H.enter(tl, '#mark', 'fade', 0.2, 0.6);`);
		if (until < total) js.push(`H.exit(tl, '#mark', 'blur', ${num(until - 0.4)}, 0.4);`);
	}

	const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=${W}, height=${H}">
<script src="assets/gsap.min.js"></script><script src="assets/runtime.js"></script>
<style>
${css.join('\n')}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${brand.bg || '#000'}}
#root{position:relative;width:100%;height:100%;overflow:hidden;font-family:${ui};color:${ink};
  background:${brand.backdrop || brand.bg || '#000'}}
.piece{position:absolute;will-change:transform,filter,opacity}
.headline{font-family:${display};line-height:1.02;letter-spacing:-0.01em;white-space:nowrap}
.headline .w,.endcard .w{display:inline-block}
.hot{color:${accent2}}
.float{overflow:hidden;box-shadow:0 40px 90px rgba(0,0,0,.45),0 8px 24px rgba(0,0,0,.25)}
.float .state{position:absolute}
.float .state img,.float .state video{display:block;width:100%}
.type .tw-caret{display:inline-block;width:.06em;height:1em;background:currentColor;vertical-align:-.12em;margin-left:.04em}
.value{display:inline-grid;white-space:nowrap}.value .val{grid-area:1/1}
.rails{display:flex;align-items:flex-start}.rails.col{flex-direction:column}
.lane{display:flex;flex-direction:column;gap:14px}
.lane .label{display:flex;align-items:center;gap:.4em;font-weight:600;color:${ink};margin-bottom:6px}
.lane .label .icon img{height:1.1em;display:block}
.lane .cards{display:flex;flex-direction:column;gap:12px}
.card{position:relative;border-radius:12px;background:#fff;box-shadow:0 18px 40px rgba(0,0,0,.4)}
.card img{display:block;width:100%;border-radius:12px}
.card .ring{position:absolute;inset:-6px;border-radius:16px;border:3px solid ${accent2};box-shadow:0 0 28px ${accent2};opacity:0;visibility:hidden}
.endcard{display:flex;flex-direction:column;align-items:center;gap:28px;text-align:center}
.endcard .title{font-family:${display};line-height:1.05;white-space:nowrap}
.endcard .url{padding:.35em 1em;border-radius:999px;background:${accent};color:#fff;font-weight:600}
</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${num(total)}" data-width="${W}" data-height="${H}">
${body.join('\n')}
</div>
<script>
const H = window.SceneRuntime;
const tl = gsap.timeline({ paused: true });
${js.join('\n')}
window.__timelines = window.__timelines || {};
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body></html>
`;
	fs.copyFileSync(path.join(HERE, 'node_modules/gsap/dist/gsap.min.js'), path.join(dir, 'assets/gsap.min.js'));
	fs.copyFileSync(path.join(HERE, 'runtime.js'), path.join(dir, 'assets/runtime.js'));
	fs.writeFileSync(path.join(dir, 'index.html'), html);
	return { dir, total };
}

// --- render --------------------------------------------------------------------------------

fs.mkdirSync(outDir, { recursive: true });
const name = script.name || path.basename(scriptFile, '.json');
for (const fmt of formats) {
	if (!FORMATS[fmt]) throw new Error(`unknown format ${fmt}`);
	const { dir, total } = buildFormat(fmt);
	console.log(`built ${dir} (${total}s)`);
	if (argv.includes('--no-render')) continue;
	const out = path.join(outDir, `${name}-${fmt}.mp4`);
	const t0 = Date.now();
	const r = spawnSync(path.join(HERE, 'node_modules/.bin/hyperframes'),
		['render', dir, '--output', out, '--fps', String(fps), '--quality', quality],
		{ stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' } });
	if (r.status !== 0) {
		console.error(r.stdout.toString());
		process.exit(r.status || 1);
	}
	console.log(`rendered ${out} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
