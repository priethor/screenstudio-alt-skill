// Example recipe: a chat composer whose model picker opens a menu outside the composer.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export default async (api) => {
	const { page } = api;
	await page.goto('file://' + path.join(path.dirname(fileURLToPath(import.meta.url)), 'app.html'));
	await api.isolate({ show: ['.composer', '.menu'], card: { selector: '.composer', radius: 16 } });
	await api.record(page.locator('.composer'), { grow: { bottom: 200 } });
	await api.rest(0.6);
	await api.travel(page.locator('.composer input'), { at: [0.1, 0.5] });
	await api.click();
	await api.type('Plan a launch post');
	api.mark('typed');
	await api.rest(0.4);
	await api.travel(page.locator('.pick'));
	await api.click();
	api.mark('menu');
	await api.rest(0.5);
	await api.travel(page.locator('.menu div', { hasText: 'Strong' }), { s: 0.6 });
	await api.rest(0.3);
	await api.click();
	await api.rest(1.2);
};
