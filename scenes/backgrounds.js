// Animated backdrops for component clips. Each preset draws on a 2D canvas as a pure function
// of time and camera offset (seeded randomness only), so renders are deterministic.
//   const draw = Backdrops.create(name, ctx, width, height, palette); draw(t, ox, oy);
(function () {
	function rng(seed) {
		let s = seed >>> 0;
		return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	}
	const TAU = Math.PI * 2;

	// Light paper with a bending grid of dots, dot size breathing in a slow radial wave.
	function dots(c, W, H, p) {
		const G = 54 * (W / 2160);
		return (t, ox, oy) => {
			c.fillStyle = p.paper; c.fillRect(0, 0, W, H);
			c.fillStyle = p.dot;
			const sx = ((ox * 0.3) % G + G) % G, sy = ((oy * 0.3) % G + G) % G;
			for (let y = -G; y < H + G; y += G) for (let x = -G; x < W + G; x += G) {
				const px = x + sx, py = y + sy;
				const fx = 20 * Math.sin(py * 0.0045 + t * 0.5) + 12 * Math.sin(px * 0.003 - t * 0.32);
				const fy = 20 * Math.cos(px * 0.004 + t * 0.42) + 12 * Math.cos(py * 0.0035 + t * 0.28);
				const r = (2.2 + 1.6 * (0.5 + 0.5 * Math.sin(Math.hypot(px - W / 2, py - H / 2) * 0.006 - t * 1.1))) * (W / 2160);
				c.beginPath(); c.arc(px + fx, py + fy, r, 0, TAU); c.fill();
			}
		};
	}

	// Cortext's circuit board, after the brand banner: traces with 45° bends and ring
	// terminals in dim blue, rows of pads, and cyan pulses running along the traces.
	function circuit(c, W, H, p) {
		const R = rng(7), S = W / 2160, M = 1.5; // world is larger than the frame for parallax
		const WW = W * M, WH = H * M;
		const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
		const traces = [];
		for (let i = 0; i < 110; i++) {
			// Denser toward the edges of the world, like the banner.
			let x = R() * WW, y = R() * WH;
			const edge = Math.min(x, WW - x, y, WH - y) / Math.min(WW, WH);
			if (edge > 0.22 && R() < 0.65) continue;
			let d = dirs[Math.floor(R() * 4)];
			const pts = [[x, y]];
			const segs = 2 + Math.floor(R() * 3);
			for (let k = 0; k < segs; k++) {
				const len = (60 + R() * 220) * S;
				if (k % 2 === 1) {
					// Diagonal bend toward the next straight run.
					const turn = R() < 0.5 ? 1 : -1;
					const n = [d[1] * turn, -d[0] * turn];
					const l = (24 + R() * 50) * S;
					x += (d[0] + n[0]) * l; y += (d[1] + n[1]) * l;
					pts.push([x, y]);
					d = n;
				}
				x += d[0] * len; y += d[1] * len;
				pts.push([x, y]);
			}
			let total = 0;
			const lens = pts.slice(1).map((q, j) => { const l = Math.hypot(q[0] - pts[j][0], q[1] - pts[j][1]); total += l; return l; });
			traces.push({ pts, lens, total, speed: (180 + R() * 260) * S, phase: R() * 10, pulse: R() < 0.55 });
		}
		const pads = [];
		for (let i = 0; i < 18; i++) pads.push({ x: R() * WW, y: R() * WH, n: 3 + Math.floor(R() * 4), v: R() < 0.5 });

		function pointAt(tr, d) {
			for (let j = 0; j < tr.lens.length; j++) {
				if (d <= tr.lens[j]) {
					const a = tr.pts[j], b = tr.pts[j + 1], k = d / tr.lens[j];
					return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
				}
				d -= tr.lens[j];
			}
			return tr.pts[tr.pts.length - 1];
		}

		return (t, ox, oy) => {
			const g = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.75);
			g.addColorStop(0, p.glow); g.addColorStop(1, p.night);
			c.fillStyle = g; c.fillRect(0, 0, W, H);
			c.save();
			c.translate(-(WW - W) / 2 + ox * 0.25, -(WH - H) / 2 + oy * 0.25);
			c.lineCap = 'round'; c.lineJoin = 'round';
			c.strokeStyle = p.trace; c.lineWidth = 2.4 * S;
			for (const tr of traces) {
				c.beginPath(); c.moveTo(tr.pts[0][0], tr.pts[0][1]);
				for (const q of tr.pts.slice(1)) c.lineTo(q[0], q[1]);
				c.stroke();
				const e = tr.pts[tr.pts.length - 1];
				c.beginPath(); c.arc(e[0], e[1], 6 * S, 0, TAU); c.stroke();
			}
			c.fillStyle = p.trace;
			for (const pd of pads) for (let k = 0; k < pd.n; k++) {
				const x = pd.x + (pd.v ? 0 : k * 16 * S), y = pd.y + (pd.v ? k * 16 * S : 0);
				c.fillRect(x, y, 7 * S, 7 * S);
			}
			// Pulses: a short bright stretch with a glow, looping along each trace.
			c.shadowColor = p.pulse; c.shadowBlur = 18 * S;
			c.strokeStyle = p.pulse; c.lineWidth = 3 * S;
			for (const tr of traces) {
				if (!tr.pulse) continue;
				const cycle = tr.total + 900 * S;
				const head = ((t * tr.speed + tr.phase * cycle) % cycle);
				if (head > tr.total + 80 * S) continue;
				c.beginPath();
				for (let k = 0; k <= 8; k++) {
					const d = Math.min(tr.total, Math.max(0, head - k * 10 * S));
					const q = pointAt(tr, d);
					k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]);
				}
				c.globalAlpha = 0.9; c.stroke(); c.globalAlpha = 1;
				if (head >= tr.total && head < tr.total + 80 * S) {
					const e = tr.pts[tr.pts.length - 1];
					c.beginPath(); c.arc(e[0], e[1], 6 * S, 0, TAU); c.fillStyle = p.pulse; c.fill(); c.fillStyle = p.trace;
				}
			}
			c.restore();
		};
	}

	// A slow neural mesh: drifting nodes, links that fade with distance, and signals that
	// travel along some links. The "digital brain" of the brand.
	function synapse(c, W, H, p) {
		const R = rng(11), S = W / 2160, M = 1.4;
		const WW = W * M, WH = H * M;
		const nodes = [];
		for (let i = 0; i < 190; i++) nodes.push({ x: R() * WW, y: R() * WH, ax: (20 + R() * 40) * S, ay: (20 + R() * 40) * S, f: 0.1 + R() * 0.25, ph: R() * TAU, hot: R() < 0.12 });
		const LINK = 300 * S;
		const signals = [];
		for (let i = 0; i < 60; i++) signals.push({ a: Math.floor(R() * nodes.length), speed: 0.35 + R() * 0.5, phase: R() * 10 });
		return (t, ox, oy) => {
			const g = c.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H / 2, W * 0.8);
			g.addColorStop(0, p.glow); g.addColorStop(1, p.night);
			c.fillStyle = g; c.fillRect(0, 0, W, H);
			c.save();
			c.translate(-(WW - W) / 2 + ox * 0.2, -(WH - H) / 2 + oy * 0.2);
			const pos = nodes.map((n) => [n.x + n.ax * Math.sin(t * n.f + n.ph), n.y + n.ay * Math.cos(t * n.f * 0.8 + n.ph)]);
			c.lineWidth = 2 * S;
			const links = [];
			for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
				const d = Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]);
				if (d > LINK) continue;
				links.push([i, j]);
				c.strokeStyle = p.trace; c.globalAlpha = 1 - d / LINK;
				c.beginPath(); c.moveTo(pos[i][0], pos[i][1]); c.lineTo(pos[j][0], pos[j][1]); c.stroke();
			}
			c.globalAlpha = 1;
			for (const [i, q] of pos.entries()) {
				const n = nodes[i];
				c.fillStyle = n.hot ? p.pulse : p.node;
				if (n.hot) { c.shadowColor = p.pulse; c.shadowBlur = 16 * S; }
				c.beginPath(); c.arc(q[0], q[1], (n.hot ? 4.2 : 3) * S, 0, TAU); c.fill();
				c.shadowBlur = 0;
			}
			// Signals hop from a node to its neighbours along live links.
			c.fillStyle = p.pulse; c.shadowColor = p.pulse; c.shadowBlur = 20 * S;
			for (const s of signals) {
				const step = Math.floor(t * s.speed + s.phase), k = (t * s.speed + s.phase) - step;
				const from = links.filter((l) => l[0] === s.a || l[1] === s.a);
				if (!from.length) continue;
				const l = from[(step * 7 + s.a) % from.length];
				const a = pos[l[0] === s.a ? l[0] : l[1]], b = pos[l[0] === s.a ? l[1] : l[0]];
				c.beginPath(); c.arc(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 3.6 * S, 0, TAU); c.fill();
			}
			c.restore();
		};
	}

	// Soft brand light drifting over the night background.
	function aurora(c, W, H, p) {
		const blobs = [[0.25, 0.3, 0.55, p.pulse, 0.11], [0.75, 0.65, 0.6, p.accent, 0.08], [0.55, 0.15, 0.45, p.accent, 0.13]];
		return (t, ox, oy) => {
			c.fillStyle = p.night; c.fillRect(0, 0, W, H);
			c.globalCompositeOperation = 'lighter';
			for (const [bx, by, br, col, f] of blobs) {
				const x = W * (bx + 0.12 * Math.sin(t * f * 2.1)) + ox * 0.15, y = H * (by + 0.1 * Math.cos(t * f * 1.7)) + oy * 0.15;
				const g = c.createRadialGradient(x, y, 0, x, y, W * br);
				g.addColorStop(0, col + '55'); g.addColorStop(1, col + '00');
				c.fillStyle = g; c.fillRect(0, 0, W, H);
			}
			c.globalCompositeOperation = 'source-over';
		};
	}

	const PRESETS = { dots, circuit, synapse, aurora };
	// Cortext brand by default; any key can be overridden from the clip config.
	const PALETTE = {
		paper: '#f4f3f0', dot: 'rgba(70,64,56,0.38)',
		night: '#040a18', glow: '#0a1a3a', trace: 'rgba(70,120,255,0.38)', node: 'rgba(120,160,255,0.75)',
		pulse: '#55e6ff', accent: '#5b8cff',
	};
	// Shadow under the floating component, per backdrop.
	const SHADOWS = {
		dots: 'drop-shadow(0 22px 40px rgba(30,28,24,.16)) drop-shadow(0 4px 10px rgba(30,28,24,.08))',
		dark: 'drop-shadow(0 30px 60px rgba(0,0,0,.55)) drop-shadow(0 0 30px rgba(85,230,255,.10))',
	};

	window.Backdrops = {
		names: Object.keys(PRESETS),
		create(name, ctx, W, H, palette) {
			if (!PRESETS[name]) throw new Error('unknown backdrop ' + name);
			return PRESETS[name](ctx, W, H, Object.assign({}, PALETTE, palette));
		},
		shadow(name) { return name === 'dots' ? SHADOWS.dots : SHADOWS.dark; },
	};
})();
