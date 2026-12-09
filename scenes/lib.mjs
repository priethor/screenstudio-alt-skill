// Helpers shared by the Playwright capture scripts.

// A target is a locator, an array of locators (their union) or a page box {x, y, width, height}.
export async function boxOf(target) {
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

// The target's box grown by `pad` on every side, clamped to the viewport.
export async function regionOf(target, pad, viewport) {
	const b = await boxOf(target);
	const x = Math.max(0, Math.floor(b.x - pad)), y = Math.max(0, Math.floor(b.y - pad));
	return {
		x, y,
		width: Math.min(viewport.width, Math.ceil(b.x + b.width + pad)) - x,
		height: Math.min(viewport.height, Math.ceil(b.y + b.height + pad)) - y,
	};
}
