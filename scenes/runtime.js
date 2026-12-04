// Browser side of scenes mode: GSAP helpers the generated composition calls to build its
// one paused timeline. Every helper takes absolute times in seconds.
(function () {
	const H = {};

	// Entrances. `kind` comes from the script; `none` leaves the element as laid out.
	H.enter = function (tl, sel, kind, t, dur) {
		const d = dur || 0.7;
		if (kind === 'none') return tl.set(sel, { autoAlpha: 1 }, t);
		if (kind === 'fade') return tl.fromTo(sel, { autoAlpha: 0 }, { autoAlpha: 1, duration: d * 0.7, ease: 'power2.out' }, t);
		if (kind === 'pop') return tl.fromTo(sel, { autoAlpha: 0, scale: 0.6 }, { autoAlpha: 1, scale: 1, duration: d, ease: 'back.out(1.6)' }, t);
		if (kind === 'drop') return tl.fromTo(sel, { autoAlpha: 0, y: -60, scale: 1.04, filter: 'blur(10px)' }, { autoAlpha: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: d, ease: 'power3.out' }, t);
		// rise: the default for floating UI, scale up out of a blur.
		return tl.fromTo(sel, { autoAlpha: 0, y: 40, scale: 0.92, filter: 'blur(18px)' }, { autoAlpha: 1, y: 0, scale: 1, filter: 'blur(0px)', duration: d, ease: 'power3.out' }, t);
	};

	H.exit = function (tl, sel, kind, t, dur) {
		const d = dur || 0.4;
		if (kind === 'cut') return tl.set(sel, { autoAlpha: 0 }, t + d);
		if (kind === 'scale') return tl.to(sel, { autoAlpha: 0, scale: 0.9, duration: d, ease: 'power2.in' }, t);
		return tl.to(sel, { autoAlpha: 0, scale: 1.04, filter: 'blur(16px)', duration: d, ease: 'power2.in' }, t);
	};

	// Reposition a piece: dx/dy in px from where it was laid out, s as a scale factor.
	H.move = function (tl, sel, t, dur, dx, dy, s) {
		tl.to(sel, { x: dx, y: dy, scale: s, duration: dur || 0.8, ease: 'power3.inOut' }, t);
	};

	// Headline words come in one by one out of a blur.
	H.words = function (tl, sel, t, stagger) {
		tl.fromTo(sel, { autoAlpha: 0, y: 24, filter: 'blur(14px)' }, { autoAlpha: 1, y: 0, filter: 'blur(0px)', duration: 0.55, stagger: stagger, ease: 'power3.out' }, t);
	};

	// Image states: each one fades over the previous (or cuts, for typing).
	H.states = function (tl, sels, times, fade) {
		sels.forEach(function (sel, i) {
			if (i === 0) return;
			if (fade > 0) tl.fromTo(sel, { autoAlpha: 0 }, { autoAlpha: 1, duration: fade, ease: 'none' }, times[i]);
			else tl.set(sel, { autoAlpha: 1 }, times[i]);
		});
	};

	// Typewriter: reveals characters one at a time; the caret blinks only while idle.
	H.type = function (tl, sel, text, t, cps) {
		const el = document.querySelector(sel + ' .tw-text');
		const state = { n: 0 };
		tl.set(el, { textContent: '' }, 0);
		tl.to(state, {
			n: text.length, duration: text.length / cps, ease: 'none',
			onUpdate: function () { el.textContent = text.slice(0, Math.round(state.n)); },
		}, t);
	};

	// Value roll: the old value leaves upward, the new one rises in.
	H.values = function (tl, sel, times) {
		const items = document.querySelectorAll(sel + ' .val');
		items.forEach(function (it, i) {
			if (i === 0) return;
			tl.to(items[i - 1], { autoAlpha: 0, yPercent: -60, filter: 'blur(6px)', duration: 0.35, ease: 'power2.in' }, times[i]);
			tl.fromTo(it, { autoAlpha: 0, yPercent: 60, filter: 'blur(6px)' }, { autoAlpha: 1, yPercent: 0, filter: 'blur(0px)', duration: 0.45, ease: 'power3.out' }, times[i] + 0.12);
		});
	};

	// A ring that lights up around an element and fades.
	H.glow = function (tl, sel, t, dur) {
		tl.fromTo(sel, { autoAlpha: 0, scale: 0.98 }, { autoAlpha: 1, scale: 1, duration: 0.3, ease: 'power2.out' }, t);
		tl.to(sel, { autoAlpha: 0, duration: 0.5, ease: 'power2.in' }, t + (dur || 1.2));
	};

	window.SceneRuntime = H;
})();
