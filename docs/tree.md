# Tree

[← Compostrap](../readme.md#documentation)

A tree that opens and closes: the categories of documents, folders, a navigation of many levels. With [sortable](sortable.md) on the same markup its items also move, so one markup serves a tree to browse and a tree to edit.

- `tree` is the tree (role `tree` with an `aria-label`), `tree-item` an item (role `treeitem`), `tree-row` its row and `tree-group` the list of its children (role `group`), one step deeper under a guide line.
- An item with children has `aria-expanded` (`true` open, `false` closed); the closed one hides its children. A leaf has none. The script keeps it in line with the children, so the server only draws the first state.
- `tree-toggle` is the chevron (a `span` with `aria-hidden`, the item itself is what the keyboard reaches); right when closed, down when open. A leaf without it keeps its room, a leaf with it (one that may get children) hides it in its place.
- In the row: `tree-icon` (a muted icon), `tree-label` (the name, cut with an ellipsis), any badge or text (right after the name; a badge as those of the sidebar menu: `badge badge-sm badge-subtle theme-primary rounded-pill` for a count), `tree-actions` (buttons or a dropdown at the end of the row).
- `tree-link` on the label makes the whole row a link; the chevron, a handle and the actions stay above it.
- `aria-selected="true"` on an item draws its row in the pill of the current page of the sidebar menu (e.g. the category shown next to the tree); the hovered row has the pill of a hovered link.
- `data-id` of an item names it for the remembered state and for `SortableList.serialize()`.

```html
<ul class="tree" role="tree" aria-label="Categories" data-tree-storage="categories">
	<li class="tree-item" role="treeitem" aria-expanded="true" data-id="12">
		<div class="tree-row">
			<span class="tree-toggle" aria-hidden="true"></span>
			<i class="bi bi-folder tree-icon" aria-hidden="true"></i>
			<span class="tree-label">Quality</span>
			<span class="badge badge-sm badge-subtle theme-primary rounded-pill">3</span>
			<div class="tree-actions dropdown">…</div>
		</div>
		<ul class="tree-group" role="group">
			<li class="tree-item" role="treeitem" data-id="15">
				<div class="tree-row">
					<i class="bi bi-folder2 tree-icon" aria-hidden="true"></i>
					<span class="tree-label">Audits</span>
				</div>
			</li>
		</ul>
	</li>
</ul>
```

A navigation: the label is a link, the current page is the selected item.

```html
<li class="tree-item" role="treeitem" aria-selected="true" data-id="15">
	<div class="tree-row">
		<span class="tree-toggle" aria-hidden="true"></span>
		<a class="tree-label tree-link" href="/documents/15" aria-current="page">Audits</a>
	</div>
</li>
```

## JavaScript

```js
import { Tree } from 'compostrap'; // or 'compostrap/tree'

Tree.init();

document.addEventListener('toggle.bs.tree', (event) => {
	const { item, open } = event.detail;
});
```

- `Tree.init()` once; it listens on the document and brings a tree drawn later (an AJAX snippet) or changed (a moved item) in line by itself.
- A click on the chevron opens or closes an item, a click on the rest of its row too, but not a click on a link, a button, a field, a handle or the actions (also an empty place of their open dropdown) in it.
- Keyboard (WAI-ARIA treeview): the tree has one place in the order of Tab, the item focused last (at first the selected one, or the first); Up and Down go to the item above or below (the children of a closed item are skipped), Right opens an item or goes to its first child, Left closes it or goes to its parent, Home and End go to the first and the last item, Enter and Space follow the link of the item or open and close it, `*` opens the items of its level, letters go to the next item of that name. A `tree-link` is out of the order of Tab (Enter on its item follows it); the buttons of `tree-actions` stay in it.
- `data-tree-storage="key"` on the tree remembers the open and closed items by their `data-id` in `sessionStorage` (`tree:key`), so a reload or a redraw keeps them; without it the server decides.
  The script is a module, it comes after the page is drawn, so the remembered closed items would jump shut. A script right after the tree sets them before the first drawing (like the head script of the compact sidebar); it needs the items with children drawn with `aria-expanded`:

  ```html
  <ul class="tree" role="tree" aria-label="Categories" data-tree-storage="categories">…</ul>
  <script>try { const tree = document.currentScript.previousElementSibling, state = JSON.parse(sessionStorage.getItem('tree:' + tree.dataset.treeStorage) || '{}'); tree.querySelectorAll('.tree-item[aria-expanded][data-id]').forEach((item) => { if (!(item.dataset.id in state)) return; const group = item.querySelector(':scope > .tree-group'); item.setAttribute('aria-expanded', state[item.dataset.id]); if (group) state[item.dataset.id] ? group.removeAttribute('hidden') : group.setAttribute('hidden', 'until-found'); }); } catch (e) { }</script>
  ```
- Buttons with `data-tree-expand="#tree"` and `data-tree-collapse="#tree"` open or close all items of the trees the selector finds (empty: every tree of the page).
- The children of a closed item are hidden by `hidden="until-found"` on its group (print it on the group of a closed item with `aria-expanded="false"`; the script keeps it in line): the find of the browser (Ctrl+F) and a link to a text (`#:~:text=Inventory`) still find them, the browser shows the found item and the tree opens it and its parents (`beforematch`, then `toggle.bs.tree`). Safari does not know it yet, there the find does not reach a closed item (as before). A group without the attribute is hidden too, only not found.
- Forced colors (the high contrast of Windows): the focus has a line in the color of the system, the selected item the colors of a selection of the system.
- `toggle.bs.tree` bubbles from an item opened or closed, with `detail` `{ item, open }`.
- `Tree.toggle(item, open)` (`open` true, false or left out to switch), `Tree.expandAll(tree)`, `Tree.collapseAll(tree)`, `Tree.reveal(item)` (opens its parents), `Tree.update(tree)` and `Tree.updateAll()` (what the script does after a change), `Tree.typeAheadDelay` (500 ms between the letters of one name).

## With sortable

The tree that moves is the tree with the classes of sortable: `tree sortable` with `data-sortable-depth`, `tree-item sortable-item`, a `sortable-handle` first in the row, and a `tree-group sortable sortable-nested` in every item, an empty one for a leaf (it is not drawn). Give an item `data-sortable-label`, the screen reader then hears its name, not the text of its children. Put the steps without dragging (`data-sortable-move="up|down|in|out"`, see [Sortable](sortable.md)) into the dropdown of actions of the row (`tree-actions`): a drag must always have a way by a click too (WCAG 2.5.7).

```html
<ul class="tree sortable" role="tree" aria-label="Categories" data-sortable-depth="3">
	<li class="tree-item sortable-item" role="treeitem" aria-expanded="true" data-id="12" data-sortable-label="Quality">
		<div class="tree-row">
			<button type="button" class="sortable-handle" aria-label="Move Quality"></button>
			<span class="tree-toggle" aria-hidden="true"></span>
			<span class="tree-label">Quality</span>
		</div>
		<ul class="tree-group sortable sortable-nested" role="group">
			<li class="tree-item sortable-item" role="treeitem" data-id="15" data-sortable-label="Audits">
				<div class="tree-row">
					<button type="button" class="sortable-handle" aria-label="Move Audits"></button>
					<span class="tree-toggle" aria-hidden="true"></span>
					<span class="tree-label">Audits</span>
				</div>
				<ul class="tree-group sortable sortable-nested" role="group"></ul>
			</li>
		</ul>
	</li>
</ul>
```

The rules of the moves are those of the tree of sortable (the middle of a row puts the item into it, its quarters before or after it, only where it fits). A closed item shows the item being dropped into it and opens after the drop; a leaf that gets a child gets its chevron, an item that loses its last child is a leaf again. The keyboard of sortable works on the handle, the keyboard of the tree on the item.

## Variables

Set on `.tree`: `--tree-indent` (one level, 1.5rem), `--tree-toggle-size` (the room of the chevron, 1.5rem; the guide line is under its middle), `--tree-arrow-size` (the chevron itself, 10px), `--tree-row-height` (2rem), `--tree-gap`, `--tree-color`, `--tree-hover-color`, `--tree-icon-color`, `--tree-line` (the guide lines), `--tree-radius`, `--tree-selected-bg` and `--tree-hover-bg` (the pills of the selected and the hovered row).
