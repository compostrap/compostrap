import { test, expect, open } from './fixtures.js';

const team = (page) => page.locator('#demo-team');
const order = (list) => list.locator(':scope > .sortable-item').evaluateAll((items) => items.map((item) => item.dataset.id));
const item = (page, id) => page.locator(`.sortable-item[data-id="${id}"]`);
const handle = (page, id) => item(page, id).locator(':scope > .sortable-handle');

/** Drags the item by its handle to the middle of the target, in small steps like a hand. */
async function drag(page, id, target, { below = false } = {}) {
	const from = await handle(page, id).boundingBox();
	const to = await target.boundingBox();
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x + 40, to.y + (below ? to.height * 0.8 : to.height * 0.2), { steps: 12 });
	await page.mouse.up();
}

/**
 * Drags the item by its handle over the row of the target (without its children) at the fraction of its height. The
 * rows move while dragging, so the target is measured again on the way, like a hand that aims.
 */
async function dragOver(page, id, target, fraction) {
	await tree(page).evaluate((element) => element.scrollIntoView({ block: 'center' }));
	const point = () => item(page, target).evaluate((element, fraction) => {
		const rect = element.getBoundingClientRect();
		const nested = element.querySelector(':scope > .sortable:has(> .sortable-item:not(.sortable-placeholder))');
		const bottom = nested ? nested.getBoundingClientRect().top : rect.bottom;
		return { x: rect.x + 60, y: rect.y + (bottom - rect.y) * fraction };
	}, fraction);
	const from = await handle(page, id).boundingBox();
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	for (let aim = 0; aim < 3; aim++) {
		const { x, y } = await point();
		await page.mouse.move(x, y, { steps: aim === 0 ? 12 : 4 });
	}
	await page.mouse.up();
}

const tree = (page) => page.locator('#demo-tree');
const children = (page, id) => order(item(page, id).locator(':scope > .sortable-nested'));

test.describe('sortable', () => {
	test('the mouse moves an item by its handle and the list tells the change', async ({ page, errors }) => {
		await open(page, 'sortable.html');
		await page.evaluate(() => {
			window.changes = [];
			document.addEventListener('change.bs.sortable', (event) => window.changes.push([event.detail.oldIndex, event.detail.newIndex]));
		});

		await drag(page, '1', item(page, '3'), { below: true });
		expect(await order(team(page))).toEqual(['2', '3', '1', '4', '5']);
		expect(await page.evaluate(() => window.changes)).toEqual([[0, 2]]);
		// nothing of the drag stays in the page
		await expect(page.locator('.sortable-ghost, .sortable-placeholder')).toHaveCount(0);
		await expect(page.locator('html')).not.toHaveClass(/sortable-active/);

		// a drop at the same place is no change
		await drag(page, '2', item(page, '2'));
		expect(await page.evaluate(() => window.changes)).toHaveLength(1);
		expect(errors).toEqual([]);
	});

	test('the keyboard grabs, moves, drops and cancels', async ({ page }) => {
		await open(page, 'sortable.html');
		await handle(page, '1').focus();

		await page.keyboard.press('Space');
		await expect(handle(page, '1')).toHaveAttribute('aria-pressed', 'true');
		await expect(item(page, '1')).toHaveClass(/sortable-grabbed/);
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(handle(page, '1')).toBeFocused();
		await page.keyboard.press('Space');
		expect(await order(team(page))).toEqual(['2', '3', '1', '4', '5']);
		await expect(handle(page, '1')).not.toHaveAttribute('aria-pressed');
		await expect(page.locator('.sortable-live')).toHaveText(/dropped, position 3 of 5/);

		await page.keyboard.press('Enter');
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Escape');
		expect(await order(team(page))).toEqual(['2', '3', '1', '4', '5']);
	});

	test('a link moves into another section and into a group, a group stays out of groups', async ({ page }) => {
		await open(page, 'sortable.html');
		const system = page.locator('.sortable[data-sortable-group="menu"]').last();
		const nested = item(page, 'blog').locator(':scope > .sortable-nested');

		// an empty section takes a link (the end of the menu, brought into view with the link above it)
		await system.evaluate((element) => element.scrollIntoView({ block: 'center' }));
		await drag(page, 'commerce.orders', system);
		expect(await order(system)).toEqual(['commerce.orders']);

		// a link goes into the group of Blog
		await drag(page, 'pages', item(page, 'blog.categories'), { below: true });
		expect(await order(nested)).toEqual(['blog.articles', 'blog.categories', 'pages', 'blog.comments']);

		// the keyboard goes on from the end of a list into the next one of the group
		await handle(page, 'admin.dashboard').focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Space');
		expect(await order(page.locator('.sortable[data-sortable-group="menu"]').nth(1))).toContain('admin.dashboard');

		// the group of Blog is not dropped into a group
		await drag(page, 'blog', item(page, 'blog.comments'));
		expect(await order(nested)).not.toContain('blog');

		await expect(page.locator('#demo-menu-save')).toBeEnabled();
		await expect(page.locator('#demo-menu-order')).toContainText('"system"');
	});

	test('only a list of the same group takes an item', async ({ page }) => {
		await open(page, 'sortable.html');
		const commerce = item(page, 'commerce.products').locator('xpath=..');
		await drag(page, '1', item(page, 'commerce.products'));
		// on its way the item may pass its own list, it never leaves it
		expect(await order(team(page))).toContain('1');
		expect(await order(commerce)).toEqual(['commerce.products', 'commerce.orders']);

		// the keyboard stops at the end of a list without a group
		await handle(page, '5').focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Space');
		expect((await order(team(page))).at(-1)).toBe('5');
	});

	test('a tree: an item goes into the middle of another, before or after it by its edges, and only where it fits', async ({ page, errors }) => {
		await open(page, 'sortable.html');
		await page.evaluate(() => {
			window.changes = 0;
			document.getElementById('demo-tree').addEventListener('change.bs.sortable', () => window.changes++);
		});

		// an empty list of an item is hidden, it is no place to drop on
		await expect(item(page, 'hr').locator(':scope > .sortable-nested')).toBeHidden();

		// the middle of a row: into it, as its last child
		await dragOver(page, 'hr', 'logistics', 0.5);
		expect(await children(page, 'logistics')).toEqual(['logistics.shipping', 'logistics.warehouse', 'hr']);

		// the upper quarter: before it
		await dragOver(page, 'safety', 'quality', 0.1);
		expect(await order(tree(page))).toEqual(['safety', 'quality', 'logistics']);

		// the lower quarter of a row with children: its first child
		await dragOver(page, 'safety', 'quality', 0.9);
		expect(await children(page, 'quality')).toEqual(['safety', 'quality.iso', 'quality.audits']);

		// three levels at most: Quality with its children does not go into a category, ISO 9001 not to the third level
		await dragOver(page, 'quality', 'logistics', 0.5);
		// (the halves of Logistics decide then, as in a list: it stays on the first level)
		expect((await order(tree(page))).sort()).toEqual(['logistics', 'quality']);
		await dragOver(page, 'quality.iso', 'logistics.shipping', 0.5);
		expect(await children(page, 'logistics.shipping')).toEqual([]);
		// a leaf goes to the third level
		await dragOver(page, 'quality.audits', 'logistics.shipping', 0.5);
		expect(await children(page, 'logistics.shipping')).toEqual(['quality.audits']);

		// every drag changed the order (the two refused ones moved the item on its own level)
		expect(await page.evaluate(() => window.changes)).toBe(6);
		await expect(page.locator('#demo-tree-order')).toContainText('"quality.audits"');
		await expect(page.locator('.sortable-ghost, .sortable-placeholder')).toHaveCount(0);
		expect(errors).toEqual([]);
	});

	test('a tree by the keyboard: Right into the item above, Left out of the parent, Up and Down among siblings', async ({ page }) => {
		await open(page, 'sortable.html');
		await handle(page, 'logistics.warehouse').focus();
		await page.keyboard.press('Space');
		await expect(page.locator('.sortable-live')).toHaveText(/level 2, position 2 of 2. Up and Down/);

		// Right: into Shipping, the item above
		await page.keyboard.press('ArrowRight');
		expect(await children(page, 'logistics.shipping')).toEqual(['logistics.warehouse']);
		await expect(page.locator('.sortable-live')).toHaveText(/level 3, position 1 of 1/);
		// no fourth level
		await page.keyboard.press('ArrowRight');
		expect(await children(page, 'logistics.shipping')).toEqual(['logistics.warehouse']);

		// Left: after its parent, twice up to the first level, then nothing
		await page.keyboard.press('ArrowLeft');
		expect(await children(page, 'logistics')).toEqual(['logistics.shipping', 'logistics.warehouse']);
		await page.keyboard.press('ArrowLeft');
		expect(await order(tree(page))).toEqual(['quality', 'logistics', 'logistics.warehouse', 'hr', 'safety']);
		await page.keyboard.press('ArrowLeft');
		expect(await order(tree(page))).toEqual(['quality', 'logistics', 'logistics.warehouse', 'hr', 'safety']);

		// Down among the siblings, it stops at the end of its list
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Space');
		expect(await order(tree(page))).toEqual(['quality', 'logistics', 'hr', 'safety', 'logistics.warehouse']);
		await expect(page.locator('.sortable-live')).toHaveText(/dropped, position 5 of 5/);

		// Escape puts it back where it was grabbed, also from another level
		await handle(page, 'hr').focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowRight');
		expect(await children(page, 'logistics')).toContain('hr');
		await page.keyboard.press('Escape');
		expect(await order(tree(page))).toEqual(['quality', 'logistics', 'hr', 'safety', 'logistics.warehouse']);
	});

	test('steps without dragging (WCAG 2.5.7): the menu of a row moves it by a click, a step that cannot be done is disabled', async ({ page }) => {
		await open(page, 'sortable.html');
		await page.evaluate(() => {
			window.changes = [];
			document.addEventListener('change.bs.sortable', (event) => window.changes.push(event.detail.item.dataset.id));
		});
		const actions = (id) => item(page, id).locator(':scope > .dropdown > [data-bs-toggle="dropdown"]');
		const step = (id, name) => item(page, id).locator(':scope > .dropdown .dropdown-item', { hasText: name });

		// a plain list: the first one cannot go up, down it goes by one place, the focus stays on its menu
		await actions('1').click();
		await expect(step('1', 'Move up')).toBeDisabled();
		await step('1', 'Move down').click();
		expect(await order(team(page))).toEqual(['2', '1', '3', '4', '5']);
		await expect(actions('1')).toBeFocused();
		await expect(page.locator('.sortable-live')).toHaveText('Jan Novák, position 2 of 5.');
		await expect(page.locator('.sortable-live')).toHaveAttribute('role', 'status');
		expect(await page.evaluate(() => window.changes)).toEqual(['1']);

		// the menu: at the end of a section into the next one of the group
		await actions('admin.dashboard').click();
		await step('admin.dashboard', 'Move down').click();
		expect((await order(item(page, 'blog').locator('xpath=..')))[0]).toBe('admin.dashboard');

		// a tree: out of its parent and into the item above again, not deeper than the tree allows
		await tree(page).evaluate((element) => element.scrollIntoView({ block: 'center' }));
		await actions('quality.iso').click();
		await expect(step('quality.iso', 'Move into the item above')).toBeDisabled();
		await step('quality.iso', 'Move out of its parent').click();
		expect((await order(tree(page))).slice(0, 2)).toEqual(['quality', 'quality.iso']);
		await expect(page.locator('.sortable-live')).toHaveText(/^ISO 9001, level 1, position 2 of/);

		await actions('quality.iso').click();
		await step('quality.iso', 'Move into the item above').click();
		expect(await children(page, 'quality')).toEqual(['quality.audits', 'quality.iso']);
		expect(await children(page, 'quality.iso')).toEqual(['quality.iso.procedures', 'quality.iso.forms']);

		// into Audits it would be the fourth level with its children
		await actions('quality.iso').click();
		await expect(step('quality.iso', 'Move into the item above')).toBeDisabled();
		await expect(step('quality.iso', 'Move out of its parent')).toBeEnabled();
	});
});
