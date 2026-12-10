/**
 * SortableList: the items of a list moved by their handle, by the mouse, a finger or the keyboard.
 *
 * - `.sortable` is the list, its direct children `.sortable-item` the items, `.sortable-handle` (a button) in an
 *   item is what is grabbed; the rest of the item stays clickable and selectable.
 * - `data-sortable-group` lets the items move between all lists of the same group (the sections of a menu); a list
 *   without a group keeps its items.
 * - A `.sortable` inside an item is one level deeper (the links of a group of the menu). An item that holds such
 *   a list is not dropped into another one, so the nesting has at most two levels.
 * - A tree: `data-sortable-depth` on the outer list allows that many levels (the outer list is the first) and every
 *   item has its `.sortable` (empty when it has no children; an empty one is hidden). The items move anywhere in
 *   the tree: over the middle of an item the dragged one goes into it (its last child), over its upper or lower
 *   quarter before or after it (after an open item with children: its first child). An item goes only where it fits with
 *   all its children. Groups do not apply: a tree keeps its items.
 * - Keyboard: Space or Enter grabs the item, the arrows move it (also into the next or the previous list of the
 *   group), Space or Enter drops it, Escape puts it back. In a tree Up and Down move it among its siblings, Right
 *   into the item above (its last child), Left out of its parent (after it). Every step is read by screen readers
 *   (`messages`).
 * - Without dragging (WCAG 2.5.7, one click instead of a drag): a button in an item with
 *   `data-sortable-move="up|down"` (in a tree also `in`, into the item above, and `out`, after its parent) moves the
 *   item one step, e.g. the items of its dropdown of actions; a dropdown that opens disables the steps that cannot be
 *   done. SortableList.move(item, direction) and canMove(item, direction) do the same from a script.
 *
 * After a drop that changed the order the item dispatches `change.bs.sortable` (it bubbles) with `detail`
 * `{ item, from, to, oldIndex, newIndex }`; SortableList.serialize(list) gives the order as the `data-id` of the
 * items, with `children` for a nested list, e.g. to send it to the server.
 *
 * Everything is delegated from the document, so lists drawn later (an AJAX snippet) need no new init().
 */
export class SortableList {
	// the time the other items take to slide to their new place (ms), 0 without animation
	static duration = 150;
	// the distance from the top or the bottom of the window where the window scrolls while dragging (px)
	static scrollEdge = 48;
	static messages = {
		grabbed: '{item} grabbed, position {position} of {count}. Arrows move it, Space drops it, Escape cancels.',
		moved: '{item}, position {position} of {count}.',
		dropped: '{item} dropped, position {position} of {count}.',
		canceled: 'Move canceled, {item} is back at position {position} of {count}.',
		// in a tree: the level too, and the arrows that change it
		treeGrabbed: '{item} grabbed, level {level}, position {position} of {count}. Up and Down move it, Right puts it into the item above, Left out of its parent, Space drops it, Escape cancels.',
		treeMoved: '{item}, level {level}, position {position} of {count}.',
	};

	// the time a message waits before it is read (ms): a move gives the focus back to a button, whose own reading
	// would otherwise swallow the message; quick steps are read once, at their end
	static announceDelay = 300;

	static _initialized = false;
	static _drag = null;
	static _grab = null;
	static _live = null;
	static _announceTimer = 0;

	static init() {
		if (this._initialized) {
			return;
		}

		this._initialized = true;
		document.addEventListener('pointerdown', (event) => this._pointerDown(event));
		document.addEventListener('keydown', (event) => this._keyDown(event));
		document.addEventListener('focusout', (event) => this._focusOut(event));
		document.addEventListener('click', (event) => this._click(event));
		document.addEventListener('show.bs.dropdown', (event) => this._dropdownShow(event));
	}

	/**
	 * Moves the item one step without dragging: 'up' or 'down' (at the end of its list into the next list of its
	 * group), in a tree also 'in' (into the item above, as its last child) and 'out' (after its parent). Like a drop
	 * it dispatches change.bs.sortable and is read by screen readers. Returns whether the item moved.
	 */
	static move(item, direction) {
		if (this._drag) {
			return false;
		}
		if (this._grab) {
			this._drop(false);
		}

		const target = this._target(item, direction);
		if (!target) {
			return false;
		}

		const from = item.parentElement;
		const oldIndex = this._items(from).indexOf(item);
		this._moveTo(target.list, target.reference, item);
		// first the listeners (a tree opens the item it went into), then the item is brought into view
		this._changed({ item, from, oldIndex });
		item.scrollIntoView({ block: 'nearest' });
		this._announce(this._depth(item.parentElement) ? 'treeMoved' : 'moved', item);
		return true;
	}

	/** Whether the item can move one step that way (see move()). */
	static canMove(item, direction) {
		return this._target(item, direction) !== null;
	}

	/** The order of a list as the data-id of its items, with the order of a nested list in `children`. */
	static serialize(list) {
		return this._items(list).map((item) => {
			const nested = item.querySelector(':scope > .sortable');
			return nested ? { id: item.dataset.id, children: this.serialize(nested) } : { id: item.dataset.id };
		});
	}

	// ---- pointer --------------------------------------------------------------------------------------------

	static _pointerDown(event) {
		const handle = event.target.closest?.('.sortable-handle');
		const item = handle?.closest('.sortable-item');
		const list = item?.parentElement;
		if (!handle || !list?.matches('.sortable') || event.button !== 0 || this._drag) {
			return;
		}

		event.preventDefault();
		if (this._grab) {
			this._drop(false);
		}

		const rect = item.getBoundingClientRect();
		const ghost = item.cloneNode(true);
		ghost.classList.add('sortable-ghost');
		ghost.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));
		ghost.removeAttribute('id');
		ghost.setAttribute('aria-hidden', 'true');
		ghost.inert = true;
		ghost.style.width = `${rect.width}px`;
		ghost.style.height = `${rect.height}px`;
		// the list-group-item of Bootstrap has its colors from its list, so the copy takes them along
		ghost.style.setProperty('--bs-list-group-bg', getComputedStyle(list).getPropertyValue('--bs-list-group-bg'));
		document.body.append(ghost);

		this._drag = {
			item,
			ghost,
			from: list,
			oldIndex: this._items(list).indexOf(item),
			offsetX: event.clientX - rect.left,
			offsetY: event.clientY - rect.top,
			x: event.clientX,
			y: event.clientY,
			frame: 0,
		};

		item.classList.add('sortable-placeholder');
		document.documentElement.classList.add('sortable-active');
		this._moveGhost();

		this._onMove = (moveEvent) => {
			this._drag.x = moveEvent.clientX;
			this._drag.y = moveEvent.clientY;
			this._moveGhost();
			this._place();
		};
		this._onUp = () => this._endDrag(false);
		this._onCancel = () => this._endDrag(true);
		this._onEscape = (keyEvent) => {
			if (keyEvent.key === 'Escape') {
				keyEvent.preventDefault();
				this._endDrag(true);
			}
		};
		document.addEventListener('pointermove', this._onMove);
		document.addEventListener('pointerup', this._onUp);
		document.addEventListener('pointercancel', this._onCancel);
		document.addEventListener('keydown', this._onEscape, true);
		this._drag.frame = requestAnimationFrame(() => this._autoScroll());
	}

	static _moveGhost() {
		const { ghost, x, y, offsetX, offsetY } = this._drag;
		ghost.style.transform = `translate(${x - offsetX}px, ${y - offsetY}px)`;
	}

	/** Moves the placeholder to the place under the pointer. */
	static _place() {
		const { item, x, y } = this._drag;
		const element = document.elementFromPoint(x, y);
		if (!element || item.contains(element)) {
			return;
		}

		// the nearest item under the pointer whose list takes the dragged item (a link of a group of another list
		// stands for its group)
		let target = element.closest('.sortable-item');
		while (target && !this._accepts(target.parentElement, item)) {
			target = target.parentElement.closest('.sortable-item');
		}

		if (target) {
			const head = this._head(target);
			if (y < head.top || y > head.bottom) {
				return;
			}

			if (this._depth(item.parentElement) && this._placeInTree(target, head)) {
				return;
			}

			const middle = head.top + head.height / 2;
			const sameList = target.parentElement === item.parentElement;
			const after = sameList
				? Boolean(item.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)
				: y > middle;
			// in its own list the item passes another one only when the pointer is over its far half, so the item
			// does not swap back and forth while the others slide
			if (sameList && (after ? y < middle : y > middle)) {
				return;
			}

			this._moveTo(target.parentElement, after ? target.nextElementSibling : target);
			return;
		}

		// an empty list, or the space under the last item of a list
		const list = element.closest('.sortable');
		if (list && this._accepts(list, item)) {
			const items = this._items(list);
			const last = items[items.length - 1];
			if (!last || (last !== item && y > last.getBoundingClientRect().bottom)) {
				this._moveTo(list, null);
			}
		}
	}

	/**
	 * A tree: over the middle of the target the item goes into it, over its upper or lower quarter before or after it
	 * (after an item with children: its first child). False when the middle does not take the item (too deep), so
	 * the halves of the target decide as in a list.
	 */
	static _placeInTree(target, head) {
		const { item, y } = this._drag;
		const nested = target.querySelector(':scope > .sortable');
		const quarter = head.height / 4;
		const upper = y < head.top + quarter;
		const lower = y > head.bottom - quarter;

		if (!upper && !lower) {
			if (!nested || !this._accepts(nested, item)) {
				return false;
			}
			if (nested.lastElementChild !== item) {
				this._moveTo(nested, null);
			}
			return true;
		}

		// the children of a closed item (a hidden list, e.g. a closed item of the tree module) do not count: after it
		const children = this._shown(nested) ? this._items(nested).filter((child) => child !== item) : [];
		if (lower && children.length > 0 && this._accepts(nested, item)) {
			this._moveTo(nested, children[0]);
		} else {
			this._moveTo(target.parentElement, lower ? target.nextElementSibling : target);
		}

		return true;
	}

	/** The part of an item over its nested list: the item itself when it has none (or a hidden one, in a tree). */
	static _head(item) {
		const rect = item.getBoundingClientRect();
		const nested = item.querySelector(':scope > .sortable');
		if (!this._shown(nested)) {
			return rect;
		}

		const bottom = nested.getBoundingClientRect().top;
		return { top: rect.top, bottom, height: bottom - rect.top };
	}

	static _autoScroll() {
		const drag = this._drag;
		if (!drag) {
			return;
		}

		const edge = this.scrollEdge;
		const step = drag.y < edge ? -(edge - drag.y) / 3 : drag.y > innerHeight - edge ? (drag.y - innerHeight + edge) / 3 : 0;
		if (step !== 0) {
			window.scrollBy(0, step);
			this._place();
		}

		drag.frame = requestAnimationFrame(() => this._autoScroll());
	}

	static _endDrag(cancel) {
		const drag = this._drag;
		if (!drag) {
			return;
		}

		cancelAnimationFrame(drag.frame);
		document.removeEventListener('pointermove', this._onMove);
		document.removeEventListener('pointerup', this._onUp);
		document.removeEventListener('pointercancel', this._onCancel);
		document.removeEventListener('keydown', this._onEscape, true);
		document.documentElement.classList.remove('sortable-active');
		drag.ghost.remove();
		drag.item.classList.remove('sortable-placeholder');
		this._drag = null;

		if (cancel) {
			this._restore(drag);
		} else {
			this._changed(drag);
		}
	}

	// ---- keyboard ---------------------------------------------------------------------------------------------

	static _keyDown(event) {
		const handle = event.target.closest?.('.sortable-handle');
		const item = handle?.closest('.sortable-item');
		if (!handle || !item?.parentElement?.matches('.sortable') || this._drag) {
			return;
		}

		const grabbed = this._grab?.item === item;

		if (event.key === ' ' || event.key === 'Enter') {
			event.preventDefault();
			if (grabbed) {
				this._drop(true);
			} else {
				if (this._grab) {
					this._drop(false);
				}
				this._grabItem(item, handle);
			}
		} else if (grabbed && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
			event.preventDefault();
			this._step(event.key === 'ArrowUp' ? 'up' : 'down');
		} else if (grabbed && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && this._depth(item.parentElement)) {
			event.preventDefault();
			this._step(event.key === 'ArrowLeft' ? 'out' : 'in');
		} else if (grabbed && event.key === 'Escape') {
			event.preventDefault();
			const grab = this._grab;
			this._release();
			this._restore(grab);
			this._announce('canceled', grab.item);
			grab.handle.focus();
		}
	}

	static _grabItem(item, handle) {
		this._grab = { item, handle, from: item.parentElement, oldIndex: this._items(item.parentElement).indexOf(item) };
		item.classList.add('sortable-grabbed');
		handle.setAttribute('aria-pressed', 'true');
		this._announce(this._depth(item.parentElement) ? 'treeGrabbed' : 'grabbed', item);
	}

	/** Moves the grabbed item one step (see _target()); the change is dispatched on the drop. */
	static _step(direction) {
		const { item, handle } = this._grab;
		const target = this._target(item, direction);
		if (!target) {
			return;
		}

		this._moveTo(target.list, target.reference);
		item.scrollIntoView({ block: 'nearest' });
		handle.focus({ preventScroll: true });
		this._announce(this._depth(item.parentElement) ? 'treeMoved' : 'moved', item);
	}

	/**
	 * Where one step takes the item, `{ list, reference }` (it goes before the reference), or null: 'up' and 'down'
	 * among its siblings, at the end of its list into the next list of its group; in a tree the level changes only
	 * by 'in' (into the item above, its last child) and 'out' (after its parent), where the item fits.
	 */
	static _target(item, direction) {
		const list = item.parentElement;
		if (!list?.matches('.sortable')) {
			return null;
		}

		const tree = this._depth(list) > 0;
		if (direction === 'up' || direction === 'down') {
			const up = direction === 'up';
			const sibling = up ? item.previousElementSibling : item.nextElementSibling;
			if (sibling?.matches('.sortable-item')) {
				return { list, reference: up ? sibling : sibling.nextElementSibling };
			}
			if (tree) {
				return null;
			}
			const lists = this._lists(item);
			const next = lists[lists.indexOf(list) + (up ? -1 : 1)];
			return next ? { list: next, reference: up ? null : this._items(next)[0] ?? null } : null;
		}

		if (tree && direction === 'in') {
			const above = item.previousElementSibling;
			const nested = above?.matches('.sortable-item') ? above.querySelector(':scope > .sortable') : null;
			return nested && this._accepts(nested, item) ? { list: nested, reference: null } : null;
		}

		if (tree && direction === 'out') {
			const parent = list.closest('.sortable-item');
			return parent && this._accepts(parent.parentElement, item) ? { list: parent.parentElement, reference: parent.nextElementSibling } : null;
		}

		return null;
	}

	// ---- steps without dragging -------------------------------------------------------------------------------

	static _click(event) {
		const control = event.target.closest?.('[data-sortable-move]');
		const item = control?.closest('.sortable-item');
		if (!item || control.disabled) {
			return;
		}

		event.preventDefault();
		// the focus stays on the item: on the button, or on the toggle of the dropdown the button was in (it closes)
		const menu = control.closest('.dropdown-menu');
		const toggle = menu?.parentElement.querySelector(':scope > [data-bs-toggle="dropdown"]');
		if (this.move(item, control.dataset.sortableMove)) {
			(toggle ?? control).focus({ preventScroll: true });
		}
	}

	/** A dropdown of actions that opens disables its steps that cannot be done. */
	static _dropdownShow(event) {
		const dropdown = event.target.parentElement;
		dropdown?.querySelectorAll('[data-sortable-move]').forEach((control) => {
			const item = control.closest('.sortable-item');
			control.disabled = !item || !this.canMove(item, control.dataset.sortableMove);
		});
	}

	static _drop(announce) {
		const grab = this._grab;
		this._release();
		if (announce) {
			this._announce('dropped', grab.item);
		}
		this._changed(grab);
	}

	static _release() {
		this._grab.item.classList.remove('sortable-grabbed');
		this._grab.handle.removeAttribute('aria-pressed');
		this._grab = null;
	}

	/** Leaving the handle by Tab or a click elsewhere drops the grabbed item where it is. */
	static _focusOut(event) {
		if (this._grab && !this._moving && event.target === this._grab.handle) {
			this._drop(true);
		}
	}

	// ---- shared -----------------------------------------------------------------------------------------------

	/**
	 * Whether the items of a nested list are drawn: not those of a closed item, hidden by display: none or by
	 * content-visibility (hidden="until-found" of the tree module), whose list keeps an empty box.
	 */
	static _shown(list) {
		return !!list && this._items(list).some((child) => child.checkVisibility());
	}

	static _items(list) {
		return [...list.children].filter((child) => child.matches('.sortable-item'));
	}

	/** Whether the list takes the item: its own list, or a list of its group, not inside the item itself. */
	static _accepts(list, item) {
		const from = item.parentElement;
		if (!list?.matches('.sortable') || item.contains(list)) {
			return false;
		}
		if (list === from) {
			return true;
		}

		// a tree: anywhere in the same tree, where the item fits with all its children
		const depth = this._depth(from);
		if (depth) {
			return this._root(list) === this._root(from) && this._level(list) + this._height(item) - 1 <= depth;
		}

		const group = from.dataset.sortableGroup;
		if (!group || list.dataset.sortableGroup !== group) {
			return false;
		}

		// at most two levels: a group of the menu is not dropped into another group
		return !(list.closest('.sortable-item') && item.querySelector(':scope > .sortable'));
	}

	/** The outer list of the tree the list is in (the list itself when it is not nested). */
	static _root(list) {
		let root = list;
		while (root.parentElement?.matches('.sortable-item') && root.parentElement.parentElement?.matches('.sortable')) {
			root = root.parentElement.parentElement;
		}
		return root;
	}

	/** The levels a tree allows (data-sortable-depth of its outer list), 0 for a list that is not a tree. */
	static _depth(list) {
		const depth = Number.parseInt(this._root(list).dataset.sortableDepth ?? '', 10);
		return depth > 0 ? depth : 0;
	}

	/** The level of a list in its tree, the outer list is 1. */
	static _level(list) {
		const root = this._root(list);
		let level = 1;
		for (let current = list; current !== root; current = current.parentElement.parentElement) {
			level++;
		}
		return level;
	}

	/** How many levels the item takes with its children (1 without them). */
	static _height(item) {
		const nested = item.querySelector(':scope > .sortable');
		const children = nested ? this._items(nested) : [];
		return 1 + Math.max(0, ...children.map((child) => this._height(child)));
	}

	/** All lists the item may move to, in the order of the page. */
	static _lists(item) {
		const group = item.parentElement.dataset.sortableGroup;
		if (!group) {
			return [item.parentElement];
		}

		return [...document.querySelectorAll('.sortable')]
			.filter((list) => list === item.parentElement || this._accepts(list, item));
	}

	/** Puts the item before `reference` in the list and slides the other items of the touched lists. */
	static _moveTo(list, reference, item = (this._drag ?? this._grab).item) {
		if (reference === item || (reference === null && list.lastElementChild === item)) {
			return;
		}

		const animate = this.duration > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		const others = animate
			? [...new Set([...list.querySelectorAll('.sortable-item'), ...item.parentElement.querySelectorAll('.sortable-item')])]
				.filter((other) => other !== item && !item.contains(other))
			: [];
		const before = new Map(others.map((other) => [other, other.getBoundingClientRect()]));

		this._insert(list, item, reference);

		for (const [other, rect] of before) {
			const now = other.getBoundingClientRect();
			const dx = rect.left - now.left;
			const dy = rect.top - now.top;
			if (dx !== 0 || dy !== 0) {
				other.animate(
					[{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
					{ duration: this.duration, easing: 'ease-out' },
				);
			}
		}
	}

	static _restore({ item, from, oldIndex }) {
		this._insert(from, item, this._items(from).filter((other) => other !== item)[oldIndex] ?? null);
	}

	/**
	 * Puts the item before the reference. moveBefore() moves it with its state: the focus stays on its button and
	 * screen readers do not read it again; where the browser has none (Safari) insertBefore() takes the focus away,
	 * the callers give it back (_moving keeps the focusout of that from dropping a grabbed item).
	 */
	static _insert(list, item, reference) {
		this._moving = true;
		try {
			if (list.moveBefore) {
				try {
					list.moveBefore(item, reference);
					return;
				} catch {
					// a move between documents or into a list not on the page: the plain way
				}
			}
			list.insertBefore(item, reference);
		} finally {
			this._moving = false;
		}
	}

	static _changed({ item, from, oldIndex }) {
		const to = item.parentElement;
		const newIndex = this._items(to).indexOf(item);
		if (to === from && newIndex === oldIndex) {
			return;
		}

		const event = new CustomEvent('change.bs.sortable', { bubbles: true, detail: { item, from, to, oldIndex, newIndex } });
		item.dispatchEvent(event);
	}

	static _announce(message, item) {
		if (!this._live) {
			// one polite status for all lists: it waits for the end of what is read now
			this._live = document.createElement('div');
			this._live.className = 'sortable-live visually-hidden';
			this._live.setAttribute('role', 'status');
			document.body.append(this._live);
		}

		const items = this._items(item.parentElement);
		const handle = item.querySelector(':scope > .sortable-handle');
		const name = item.dataset.sortableLabel || handle?.getAttribute('aria-label')?.replace(/^Move\s+/, '') || item.textContent.trim();
		const text = this.messages[message]
			.replace('{item}', name)
			.replace('{level}', String(this._level(item.parentElement)))
			.replace('{position}', String(items.indexOf(item) + 1))
			.replace('{count}', String(items.length));

		// emptied first, so the same message twice (two steps to the same place) is read again
		this._live.textContent = '';
		clearTimeout(this._announceTimer);
		this._announceTimer = setTimeout(() => {
			this._live.textContent = text;
		}, this.announceDelay);
	}
}
