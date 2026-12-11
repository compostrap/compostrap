import { test, expect, open } from './fixtures.js';

const categories = (page) => page.locator('#demo-categories');
const item = (tree, id) => tree.locator(`.tree-item[data-id="${id}"]`);
const row = (tree, id) => item(tree, id).locator(':scope > .tree-row');
const children = (tree, id) => item(tree, id).locator(':scope > .tree-group > .tree-item')
	.evaluateAll((items) => items.map((child) => child.dataset.id));

/**
 * Drags an item of the moving tree by its handle over the row of another at the fraction of its height (the middle
 * by default), aiming again as rows move.
 */
async function dragInto(page, id, target, fraction = 0.5) {
	const tree = page.locator('#demo-move');
	await tree.evaluate((element) => element.scrollIntoView({ block: 'center' }));
	const from = await item(tree, id).locator(':scope > .tree-row > .sortable-handle').boundingBox();
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	for (let aim = 0; aim < 3; aim++) {
		const to = await row(tree, target).boundingBox();
		await page.mouse.move(to.x + 120, to.y + to.height * fraction, { steps: aim === 0 ? 12 : 4 });
	}
	await page.mouse.up();
}

test.describe('tree', () => {
	test('a badge stands right after the name, the actions at the end of the row; a long name is cut, not the badge', async ({ page, errors }) => {
		await open(page, 'tree.html');
		const tree = categories(page);
		const measure = () => row(tree, 'quality').evaluate((element) => {
			const box = (selector) => element.querySelector(selector).getBoundingClientRect();
			const label = element.querySelector('.tree-label');
			// the end of the text of the name (a label grown to the badge would have its box there too), or of its box
			// when the name is cut
			const text = document.createRange();
			text.selectNodeContents(label);
			const end = Math.min(text.getBoundingClientRect().right, box('.tree-label').right);
			return {
				gap: box('.badge').left - end,
				badge: box('.badge').width,
				actionsAtEnd: Math.round(element.getBoundingClientRect().right - box('.tree-actions').right),
				cut: label.scrollWidth > label.clientWidth,
			};
		});

		const short = await measure();
		expect(short.gap).toBeCloseTo(6, 0); // --tree-gap
		expect(short.actionsAtEnd).toBe(8); // the right padding of the row
		expect(short.cut).toBe(false);

		await row(tree, 'quality').locator('.tree-label').evaluate((label) => { label.textContent = 'Quality '.repeat(40); });
		const long = await measure();
		expect(long.cut).toBe(true);
		expect(long.badge).toBe(short.badge);
		expect(long.gap).toBeCloseTo(6, 0);
		expect(long.actionsAtEnd).toBe(8);
		expect(errors).toEqual([]);
	});

	test('a click on the chevron or the row opens and closes an item, not a click on its actions', async ({ page, errors }) => {
		await open(page, 'tree.html');
		const tree = categories(page);
		await page.evaluate(() => {
			window.toggles = [];
			document.addEventListener('toggle.bs.tree', (event) => window.toggles.push([event.detail.item.dataset.id, event.detail.open]));
		});

		await row(tree, 'quality').locator('.tree-toggle').click();
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'false');
		await expect(item(tree, 'quality.audits')).toBeHidden();

		await row(tree, 'quality').locator('.tree-label').click();
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'true');
		await expect(item(tree, 'quality.audits')).toBeVisible();

		// the menu of the row opens, the item stays open
		await row(tree, 'quality').getByRole('button', { name: 'Actions of Quality' }).click();
		await expect(row(tree, 'quality').locator('.dropdown-menu')).toBeVisible();
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'true');
		// neither a click on an empty place of the menu (its divider)
		await row(tree, 'quality').locator('.dropdown-divider').click();
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('Escape');

		// an open menu is above the rows below it: nothing of them covers its items
		await row(tree, 'quality.audits').getByRole('button', { name: 'Actions of Audits' }).click();
		const covered = await row(tree, 'quality.audits').locator('.dropdown-item').evaluateAll((links) => links.filter((link) => {
			const rect = link.getBoundingClientRect();
			// the right end of an item, where the actions of the rows below stand
			return !link.contains(document.elementFromPoint(rect.right - 4, rect.top + rect.height / 2));
		}).length);
		expect(covered).toBe(0);
		await page.keyboard.press('Escape');

		// a leaf has no state and its click changes nothing
		await row(tree, 'hr').click();
		await expect(item(tree, 'hr')).not.toHaveAttribute('aria-expanded');

		expect(await page.evaluate(() => window.toggles)).toEqual([['quality', false], ['quality', true]]);
		expect(errors).toEqual([]);
	});

	test('the keyboard of a tree: one place in Tab, the arrows, Home and End, letters and *', async ({ page }) => {
		await open(page, 'tree.html');
		const tree = categories(page);
		await expect(tree.locator('.tree-item[tabindex="0"]')).toHaveCount(1);
		await item(tree, 'quality').focus();

		await page.keyboard.press('ArrowDown');
		await expect(item(tree, 'quality.iso')).toBeFocused();
		await expect(item(tree, 'quality.iso')).toHaveAttribute('tabindex', '0');
		await expect(item(tree, 'quality')).toHaveAttribute('tabindex', '-1');

		// Left closes an open item, then goes to its parent; Right opens it, then goes to its first child
		await page.keyboard.press('ArrowLeft');
		await expect(item(tree, 'quality.iso')).toHaveAttribute('aria-expanded', 'false');
		await page.keyboard.press('ArrowLeft');
		await expect(item(tree, 'quality')).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(item(tree, 'quality.iso')).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(item(tree, 'quality.iso')).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('ArrowRight');
		await expect(item(tree, 'quality.iso.procedures')).toBeFocused();

		// a closed item is skipped with its children
		await page.keyboard.press('End');
		await expect(item(tree, 'safety')).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowUp');
		await expect(item(tree, 'production')).toBeFocused();
		await page.keyboard.press('Home');
		await expect(item(tree, 'quality')).toBeFocused();

		// a letter goes to the next item of that name, * opens the items of the level
		await page.keyboard.press('h');
		await expect(item(tree, 'hr')).toBeFocused();
		await page.keyboard.press('*');
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'true');

		// Enter opens and closes an item without a link; closing the parent of the focused item takes the focus
		await item(tree, 'quality.iso.forms').focus();
		await page.keyboard.press('ArrowLeft');
		await expect(item(tree, 'quality.iso')).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(item(tree, 'quality.iso')).toHaveAttribute('aria-expanded', 'false');

		// Tab leaves the tree from its one place (to the actions of the rows), Shift+Tab comes back to it
		await item(tree, 'quality').focus();
		await page.keyboard.press('Shift+Tab');
		await expect(page.locator('[data-tree-collapse="#demo-categories"]')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(item(tree, 'quality')).toBeFocused();
	});

	test('a navigation: the selected item is the place in Tab, Enter follows the link, the links are out of Tab', async ({ page }) => {
		await open(page, 'tree.html');
		const nav = page.locator('#demo-nav');
		await expect(item(nav, 'logistics.warehouse')).toHaveAttribute('tabindex', '0');
		await expect(nav.locator('.tree-link:not([tabindex="-1"])')).toHaveCount(0);

		await item(nav, 'logistics.warehouse').focus();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/#logistics\.warehouse\.inventory$/);

		// the chevron of a row that is a link opens it, the link is not followed
		await row(nav, 'logistics').locator('.tree-toggle').click();
		await expect(item(nav, 'logistics')).toHaveAttribute('aria-expanded', 'false');
		await expect(page).toHaveURL(/#logistics\.warehouse\.inventory$/);
	});

	test('the tree remembers what is open, the buttons open and close all', async ({ page }) => {
		await open(page, 'tree.html');
		const tree = categories(page);
		await row(tree, 'quality').locator('.tree-toggle').click();
		await row(tree, 'production').locator('.tree-toggle').click();

		// a reload keeps the state (every test starts with an empty session)
		await page.reload();
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'false');
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'true');
		// the other trees of the page keep the state of the server
		await expect(item(page.locator('#demo-nav'), 'production')).toHaveAttribute('aria-expanded', 'false');

		await page.locator('[data-tree-collapse="#demo-categories"]').click();
		await expect(tree.locator('.tree-item[aria-expanded="true"]')).toHaveCount(0);
		await expect(tree.locator('.tree-item:visible')).toHaveCount(5);
		await page.locator('[data-tree-expand="#demo-categories"]').click();
		await expect(tree.locator('.tree-item[aria-expanded="false"]')).toHaveCount(0);
		await expect(item(page.locator('#demo-nav'), 'production')).toHaveAttribute('aria-expanded', 'false');
	});

	test('with sortable: a closed item opens for the item dropped into it, a leaf becomes a parent and back', async ({ page, errors }) => {
		await open(page, 'tree.html');
		const tree = page.locator('#demo-move');
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'false');

		await dragInto(page, 'hr', 'production');
		expect(await children(tree, 'production')).toEqual(['production.assembly', 'production.painting', 'production.maintenance', 'hr']);
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'true');
		await expect(item(tree, 'hr')).toBeVisible();

		// a leaf takes its first child: it gets the state and the chevron
		await expect(row(tree, 'logistics.shipping').locator('.tree-toggle')).toBeHidden();
		await dragInto(page, 'safety', 'logistics.shipping');
		expect(await children(tree, 'logistics.shipping')).toEqual(['safety']);
		await expect(item(tree, 'logistics.shipping')).toHaveAttribute('aria-expanded', 'true');
		await expect(row(tree, 'logistics.shipping').locator('.tree-toggle')).toBeVisible();

		// the parent of its only child moved away is a leaf again
		await dragInto(page, 'logistics.warehouse.inventory', 'quality');
		await expect(item(tree, 'logistics.warehouse')).not.toHaveAttribute('aria-expanded');
		expect(await children(tree, 'quality')).toContain('logistics.warehouse.inventory');

		// the handles stand under each other: a leaf keeps the room of the chevron after its handle
		const handles = await tree.locator(':scope > .tree-item > .tree-row > .sortable-handle').evaluateAll((all) => all.map((handle) => Math.round(handle.getBoundingClientRect().x)));
		expect(new Set(handles).size).toBe(1);

		await expect(page.locator('#demo-move-save')).toBeEnabled();
		await expect(page.locator('.sortable-ghost, .sortable-placeholder')).toHaveCount(0);
		expect(errors).toEqual([]);
	});

	test('a change of the page updates only the trees it touched, a tree drawn later is set up by itself', async ({ page }) => {
		await open(page, 'tree.html');
		await page.evaluate(async () => {
			// through the entry of the page: after an edit Vite serves tree.js with ?t=…, the same module the page uses
			const { Tree } = await import('/src/js/index.js');
			const update = Tree.update.bind(Tree);
			window.updated = [];
			Tree.update = (tree) => {
				window.updated.push(tree.id || 'new');
				update(tree);
			};
		});

		// a change outside the trees costs no update
		await page.evaluate(() => document.body.append(document.createElement('div')));
		await page.evaluate(() => new Promise(requestAnimationFrame));
		expect(await page.evaluate(() => window.updated)).toEqual([]);

		// a new child in one tree: that tree once, and its new parent gets its state
		await page.evaluate(() => {
			const group = document.createElement('ul');
			group.className = 'tree-group';
			group.innerHTML = '<li class="tree-item" role="treeitem" data-id="hr.new"><div class="tree-row"><span class="tree-label">New</span></div></li>';
			document.querySelector('#demo-categories [data-id="hr"]').append(group);
			document.querySelector('#demo-categories [data-id="hr"] > .tree-group').append(group.firstElementChild.cloneNode(true));
		});
		await expect(item(categories(page), 'hr')).toHaveAttribute('aria-expanded', 'true');
		expect(await page.evaluate(() => window.updated)).toEqual(['demo-categories']);

		// a tree drawn later (an AJAX snippet) gets its place in Tab
		await page.evaluate(() => {
			const box = document.createElement('div');
			box.innerHTML = '<ul class="tree" role="tree" aria-label="Late"><li class="tree-item" role="treeitem"><div class="tree-row"><span class="tree-label">Late</span></div></li></ul>';
			document.querySelector('#demo-categories').after(box);
		});
		await expect(page.locator('.tree[aria-label="Late"] .tree-item')).toHaveAttribute('tabindex', '0');
		expect(await page.evaluate(() => window.updated)).toEqual(['demo-categories', 'new']);
	});

	test('with sortable: a drop is no click on the row, the lower edge of a closed item puts the item after it', async ({ page }) => {
		await open(page, 'tree.html');
		const tree = page.locator('#demo-move');
		await page.evaluate(() => {
			window.toggles = 0;
			document.addEventListener('toggle.bs.tree', () => window.toggles++);
		});

		// a drop at the same place: the row under the pointer is the item's own, it does not open or close
		await dragInto(page, 'quality', 'quality', 0.5);
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'true');
		expect(await page.evaluate(() => window.toggles)).toBe(0);

		// the lower quarter of the closed Production: after it, not into its hidden children
		await dragInto(page, 'safety', 'production', 0.9);
		expect(await tree.locator(':scope > .tree-item').evaluateAll((all) => all.map((one) => one.dataset.id)))
			.toEqual(['quality', 'logistics', 'production', 'safety', 'hr']);
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'false');
	});


	test('a remembered closed item is closed before the page is drawn, nothing jumps when the script comes late', async ({ page }) => {
		await page.addInitScript(() => {
			sessionStorage.setItem('tree:demo-categories', JSON.stringify({ quality: false, logistics: false }));
			window.shifts = 0;
			new PerformanceObserver((list) => {
				// the content of the page (the icons of the menu change their hidden box when their font comes, unseen)
				for (const entry of list.getEntries()) {
					if (entry.sources.some((source) => source.node && document.querySelector('main')?.contains(source.node))) {
						window.shifts += entry.value;
					}
				}
			}).observe({ type: 'layout-shift', buffered: true });
		});
		// a slow answer: the scripts come long after the page is drawn
		await page.route(/\.(js|ts)(\?|$)/, async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 300));
			await route.continue();
		});
		await page.goto('tree.html');
		await expect(page.locator('#demo-move-order')).not.toBeEmpty({ timeout: 30000 });

		const tree = page.locator('#demo-categories');
		await expect(item(tree, 'quality')).toHaveAttribute('aria-expanded', 'false');
		await expect(item(tree, 'logistics')).toHaveAttribute('aria-expanded', 'false');
		expect(await page.evaluate(() => window.shifts)).toBe(0);
	});

	test('forced colors (high contrast): the dots of a handle, the focus and the selected item stay seen', async ({ browser }) => {
		const context = await browser.newContext({ forcedColors: 'active' });
		const page = await context.newPage();
		await open(page, 'tree.html');
		const canvas = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

		const dots = await page.locator('#demo-move .sortable-handle').first().evaluate((element) => getComputedStyle(element, '::before').backgroundColor);
		expect(dots).not.toBe(canvas);

		await item(page.locator('#demo-categories'), 'quality').focus();
		await page.keyboard.press('ArrowDown');
		const ring = await row(page.locator('#demo-categories'), 'quality.iso').evaluate((element) => getComputedStyle(element).outlineStyle);
		expect(ring).toBe('solid');

		const selected = await row(page.locator('#demo-nav'), 'logistics.warehouse').evaluate((element) => getComputedStyle(element).backgroundColor);
		expect(selected).not.toBe(canvas);
		await context.close();
	});

	test('the find of the browser reaches a closed item (hidden="until-found"): a link to its text opens it', async ({ page }) => {
		await open(page, 'tree.html');
		const tree = page.locator('#demo-categories');
		const group = item(tree, 'production').locator(':scope > .tree-group');
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'false');
		await expect(group).toHaveAttribute('hidden', 'until-found');
		await expect(row(tree, 'production.painting')).toBeHidden();
		// the closed group takes no room: Production is followed right by HR
		const production = await row(tree, 'production').boundingBox();
		const hr = await row(tree, 'hr').boundingBox();
		expect(hr.y - (production.y + production.height)).toBeLessThan(4);

		// a link to a text, like the find of the browser (Ctrl+F), which a test cannot press
		await page.goto('tree.html#:~:text=Painting');
		await expect(item(tree, 'production')).toHaveAttribute('aria-expanded', 'true');
		await expect(group).not.toHaveAttribute('hidden');
		await expect(row(tree, 'production.painting')).toBeVisible();
		await expect(row(page.locator('#demo-nav'), 'production.painting')).toBeHidden();

		// closed again by a click, hidden again
		await row(tree, 'production').locator('.tree-toggle').click();
		await expect(group).toHaveAttribute('hidden', 'until-found');
		await expect(row(tree, 'production.painting')).toBeHidden();
	});
});
