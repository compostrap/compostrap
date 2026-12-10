/**
 * Tree: the items of a `.tree` open and close, by a click and by the keyboard of a tree (WAI-ARIA treeview).
 *
 * - `.tree` (role tree) holds `.tree-item` (role treeitem), an item `.tree-row` and its children in `.tree-group`
 *   (role group). An item with children has `aria-expanded`; the script keeps it in line with the children (an item
 *   that gets its first child opens, one that loses its last child is a leaf again), so the server only draws it.
 * - A click on the chevron (`.tree-toggle`) opens or closes the item, a click on the rest of its row too, unless it is
 *   a click on a link, a button, a field or the actions in the row (a `.tree-link` covers the whole row and keeps its own click; it
 *   is out of the order of Tab, Enter on its item follows it).
 * - Keyboard: the tree has one place in the order of Tab (the item focused last). Up and Down go to the item above or
 *   below, Right opens an item or goes to its first child, Left closes it or goes to its parent, Home and End to the
 *   first and the last item, Enter and Space follow the link of the item or open and close it, `*` opens the items of
 *   its level, a letter goes to the next item of that name.
 * - `data-tree-storage="key"` on the tree remembers the open and closed items (by their `data-id`) in the session,
 *   so a tree drawn again (a reload, an AJAX snippet) keeps them; without it the server decides. The script comes
 *   after the first drawing (a module), so a closed item would jump shut: a script right after the tree sets the
 *   remembered state before (see docs/tree.md).
 * - Buttons with `data-tree-expand` or `data-tree-collapse` open or close all items of the trees their value selects
 *   (a selector, empty for every tree of the page).
 * - With sortable on the same markup an item dropped into a closed one opens it (`change.bs.sortable`).
 * - The children of a closed item are hidden by `hidden="until-found"` on its group (the script keeps it in line with
 *   aria-expanded, the server may print it): the find of the browser (Ctrl+F) and a link to a text (#:~:text=) still
 *   reach them, the browser shows the found item and the item opens (`beforematch`). A browser without it (Safari)
 *   keeps them hidden from the find.
 *
 * Opening or closing an item dispatches `toggle.bs.tree` (it bubbles) with `detail` `{ item, open }`. Everything is
 * delegated from the document and a tree drawn later is set up by itself, so there is no init per tree.
 */
export class Tree {
	// how long the letters typed one after another search one name (ms)
	static typeAheadDelay = 500;

	static _initialized = false;
	// the trees changed since the last update, brought in line once in a microtask
	static _pending = new Set();
	static _typed = '';
	static _typedAt = 0;

	static init() {
		if (this._initialized) {
			return;
		}

		this._initialized = true;
		document.addEventListener('click', (event) => this._click(event));
		document.addEventListener('keydown', (event) => this._keyDown(event));
		document.addEventListener('focusin', (event) => this._focusIn(event));
		document.addEventListener('change.bs.sortable', (event) => this._sorted(event));
		// the find of the browser found a text in a closed item: it opens, with its closed parents
		document.addEventListener('beforematch', (event) => this._found(event), true);

		// a tree drawn or changed later (a snippet, a moved item) is brought in line once after the change; only the
		// trees the change touched, the rest of the page costs a look at the records
		new MutationObserver((records) => this._observe(records)).observe(document.documentElement, { childList: true, subtree: true });
		this.updateAll();
	}

	/** Brings every tree of the page in line with its markup and its remembered state. */
	static updateAll() {
		document.querySelectorAll('.tree').forEach((tree) => this.update(tree));
	}

	/**
	 * Brings a tree in line: aria-expanded by the children, the remembered state, one item in the order of Tab. It
	 * reads only the markup (no layout) and writes only what differs, so it is cheap also while an item is dragged.
	 */
	static update(tree) {
		const stored = this._stored(tree);
		const items = [...tree.querySelectorAll('.tree-item')];
		for (const item of items) {
			if (this._children(item).length === 0) {
				this._attr(item, 'aria-expanded', null);
			} else if (item.dataset.id !== undefined && item.dataset.id in stored) {
				this._attr(item, 'aria-expanded', String(stored[item.dataset.id]));
			} else if (!item.hasAttribute('aria-expanded')) {
				this._attr(item, 'aria-expanded', 'true');
			}
			this._hide(item);
		}

		const visible = items.filter((item) => this._shown(item, tree));
		const current = visible.find((item) => item.getAttribute('tabindex') === '0')
			?? visible.find((item) => item.getAttribute('aria-selected') === 'true')
			?? visible[0];
		for (const item of items) {
			this._attr(item, 'tabindex', item === current ? '0' : '-1');
		}
		// the link of an item is followed by Enter on the item, the arrows reach it, so Tab does not go through all
		tree.querySelectorAll('.tree-link').forEach((link) => this._attr(link, 'tabindex', '-1'));
	}

	/** Opens (true), closes (false) or switches (undefined) an item with children. */
	static toggle(item, open) {
		if (!item.hasAttribute('aria-expanded')) {
			return;
		}

		const now = item.getAttribute('aria-expanded') === 'true';
		const next = open ?? !now;
		if (next === now) {
			return;
		}

		item.setAttribute('aria-expanded', String(next));
		this._hide(item);
		const tree = item.closest('.tree');
		// a closed item takes the focus of its children with it
		if (!next && item.querySelector('.tree-item[tabindex="0"]')) {
			const focused = item.querySelector('.tree-item:focus-within') !== null;
			this._rove(tree, item);
			if (focused) {
				item.focus();
			}
		}
		this._save(tree);
		item.dispatchEvent(new CustomEvent('toggle.bs.tree', { bubbles: true, detail: { item, open: next } }));
	}

	static expandAll(tree) {
		tree.querySelectorAll('.tree-item[aria-expanded]').forEach((item) => this.toggle(item, true));
	}

	static collapseAll(tree) {
		tree.querySelectorAll('.tree-item[aria-expanded]').forEach((item) => this.toggle(item, false));
	}

	/** Opens the parents of an item, so it is seen. */
	static reveal(item) {
		for (let parent = this._parent(item); parent; parent = this._parent(parent)) {
			this.toggle(parent, true);
		}
	}

	// ---- events -----------------------------------------------------------------------------------------------

	static _click(event) {
		const button = event.target.closest?.('[data-tree-expand], [data-tree-collapse]');
		if (button) {
			const selector = button.getAttribute('data-tree-expand') ?? button.getAttribute('data-tree-collapse');
			const open = button.hasAttribute('data-tree-expand');
			document.querySelectorAll(selector || '.tree').forEach((tree) => (open ? this.expandAll(tree) : this.collapseAll(tree)));
			return;
		}

		const row = event.target.closest?.('.tree-row');
		const item = row?.parentElement;
		if (!item?.matches('.tree-item') || !item.hasAttribute('aria-expanded')) {
			return;
		}

		const toggle = event.target.closest('.tree-toggle');
		// the actions (also an empty place of their open dropdown) and the handle keep their clicks
		const control = event.target.closest('a, button, input, select, textarea, label, [contenteditable], .tree-actions, .sortable-handle');
		if (toggle || !control || !row.contains(control)) {
			this.toggle(item);
		}
	}

	static _focusIn(event) {
		const item = event.target;
		if (item.matches?.('.tree-item') && item.getAttribute('tabindex') !== '0') {
			this._rove(item.closest('.tree'), item);
		}
	}

	static _keyDown(event) {
		const item = event.target;
		if (!item.matches?.('.tree-item') || event.altKey || event.ctrlKey || event.metaKey) {
			return;
		}

		const tree = item.closest('.tree');
		const visible = this._visible(tree);
		const index = visible.indexOf(item);
		const open = item.getAttribute('aria-expanded');
		let target = null;

		switch (event.key) {
			case 'ArrowDown':
				target = visible[index + 1];
				break;
			case 'ArrowUp':
				target = visible[index - 1];
				break;
			case 'Home':
				target = visible[0];
				break;
			case 'End':
				target = visible[visible.length - 1];
				break;
			case 'ArrowRight':
				if (open === 'false') {
					this.toggle(item, true);
				} else if (open === 'true') {
					target = this._children(item)[0];
				}
				break;
			case 'ArrowLeft':
				if (open === 'true') {
					this.toggle(item, false);
				} else {
					target = this._parent(item);
				}
				break;
			case 'Enter':
			case ' ': {
				const link = item.querySelector(':scope > .tree-row .tree-link');
				if (link) {
					link.click();
				} else {
					this.toggle(item);
				}
				break;
			}
			case '*':
				[...item.parentElement.children].filter((sibling) => sibling.matches('.tree-item')).forEach((sibling) => this.toggle(sibling, true));
				break;
			default:
				if (event.key.length === 1 && event.key.trim() !== '') {
					target = this._typeAhead(event.key, visible, index);
					break;
				}
				return;
		}

		event.preventDefault();
		if (target) {
			this._rove(tree, target);
			target.focus();
		}
	}

	/** After a move of sortable: the tree in line with the new children, the parents of the item open. */
	static _sorted(event) {
		const item = event.detail?.item;
		const tree = item?.closest('.tree');
		if (!tree) {
			return;
		}

		this.update(tree);
		this.reveal(item);
	}

	// ---- shared -----------------------------------------------------------------------------------------------

	/** The trees a change of the page touched: the tree around the changed list, a tree among the new nodes. */
	static _observe(records) {
		const first = this._pending.size === 0;
		for (const record of records) {
			const around = record.target.closest?.('.tree');
			if (around) {
				this._pending.add(around);
			}
			for (const node of record.addedNodes) {
				if (node.nodeType !== Node.ELEMENT_NODE) {
					continue;
				}
				if (node.matches('.tree')) {
					this._pending.add(node);
				}
				node.querySelectorAll('.tree').forEach((tree) => this._pending.add(tree));
			}
		}

		if (first && this._pending.size > 0) {
			queueMicrotask(() => {
				const trees = [...this._pending];
				this._pending.clear();
				trees.filter((tree) => tree.isConnected).forEach((tree) => this.update(tree));
			});
		}
	}

	/** Sets an attribute (null removes it) only when it differs, so an update changes nothing it need not. */
	static _attr(element, name, value) {
		if (element.getAttribute(name) !== value) {
			if (value === null) {
				element.removeAttribute(name);
			} else {
				element.setAttribute(name, value);
			}
		}
	}

	/** The group of a closed item is hidden until the find of the browser finds a text in it, an open one is not. */
	static _hide(item) {
		const group = item.querySelector(':scope > .tree-group');
		if (group) {
			this._attr(group, 'hidden', item.getAttribute('aria-expanded') === 'false' ? 'until-found' : null);
		}
	}

	static _found(event) {
		const item = event.target.matches?.('.tree-group') ? event.target.parentElement : null;
		if (item?.matches('.tree-item')) {
			this.toggle(item, true);
			this.reveal(item);
		}
	}

	static _children(item) {
		const group = item.querySelector(':scope > .tree-group');
		return group ? [...group.children].filter((child) => child.matches('.tree-item')) : [];
	}

	static _parent(item) {
		return item.parentElement?.closest('.tree-item') ?? null;
	}

	/** The items of the tree that are seen, in their order: not the children of a closed item (read from the markup). */
	static _visible(tree) {
		return [...tree.querySelectorAll('.tree-item')].filter((item) => this._shown(item, tree));
	}

	static _shown(item, tree) {
		for (let parent = this._parent(item); parent && tree.contains(parent); parent = this._parent(parent)) {
			if (parent.getAttribute('aria-expanded') === 'false') {
				return false;
			}
		}
		return true;
	}

	/** Makes the item the place of the tree in the order of Tab. */
	static _rove(tree, item) {
		tree.querySelectorAll('.tree-item[tabindex="0"]').forEach((other) => other.setAttribute('tabindex', '-1'));
		item.setAttribute('tabindex', '0');
	}

	static _typeAhead(key, visible, index) {
		const now = Date.now();
		this._typed = now - this._typedAt < this.typeAheadDelay ? this._typed + key.toLowerCase() : key.toLowerCase();
		this._typedAt = now;

		// a new search starts after the current item, a longer one may stay on it
		const start = this._typed.length > 1 ? index : index + 1;
		const ordered = [...visible.slice(start), ...visible.slice(0, start)];
		return ordered.find((other) => this._name(other).toLowerCase().startsWith(this._typed)) ?? null;
	}

	static _name(item) {
		return (item.querySelector(':scope > .tree-row .tree-label') ?? item.querySelector(':scope > .tree-row'))?.textContent.trim() ?? '';
	}

	static _stored(tree) {
		const key = tree.dataset.treeStorage;
		if (!key) {
			return {};
		}

		try {
			return JSON.parse(sessionStorage.getItem(`tree:${key}`) ?? '{}') ?? {};
		} catch {
			return {};
		}
	}

	static _save(tree) {
		const key = tree?.dataset.treeStorage;
		if (!key) {
			return;
		}

		const state = this._stored(tree);
		tree.querySelectorAll('.tree-item[aria-expanded][data-id]').forEach((item) => {
			state[item.dataset.id] = item.getAttribute('aria-expanded') === 'true';
		});
		try {
			sessionStorage.setItem(`tree:${key}`, JSON.stringify(state));
		} catch {
			// a full or a forbidden storage only forgets the state
		}
	}
}
