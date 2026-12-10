# Sortable

[← Compostrap](../readme.md#documentation)

Items of a list moved by a handle of dots: by the mouse, a finger or the keyboard. Made for the order of the menu of the administration (the links the packages add, put in order by the user), the photos of a product or any rows of a list.

- `sortable` is the list, its direct children `sortable-item` are the items. A `list-group` of Bootstrap gives the rows their look; the module only lays out an item as a row (the handle, then the content).
- `sortable-handle` is a button with six dots, drawn by the module (no icon font). Only the handle starts a move, so the rest of an item stays a link, a text to select or a form.
- `data-sortable-group` lets the items move between all lists of the same group (the sections of the menu). A list without a group keeps its items.
- `sortable-nested` is a list inside an item, one level deeper (the links of a group of the menu). An item that holds a nested list is not dropped into another nested list, so there are at most two levels.
- `data-sortable-empty` is the text of an empty list, which stays a place to drop on.
- `data-sortable-depth` on the outer list makes it a tree of that many levels (below).
- `data-id` of an item is what `SortableList.serialize()` returns.

While moving, the item stays in the list as a tinted place with a dashed line (`sortable-placeholder`) and a copy follows the pointer (`sortable-ghost`); the other items slide to their new places. An item grabbed by the keyboard is `sortable-grabbed` and its handle `aria-pressed="true"`.

```html
<ul class="list-group sortable" data-sortable-group="menu" data-sortable-empty="Drop a link here">
	<li class="list-group-item sortable-item" data-id="blog">
		<button type="button" class="sortable-handle" aria-label="Move Blog"></button>
		<i class="bi bi-journal-text" aria-hidden="true"></i>
		<span class="list-row-text">Blog</span>
		<ul class="list-group sortable sortable-nested" data-sortable-group="menu" data-sortable-empty="Drop a link here">
			<li class="list-group-item sortable-item" data-id="blog.articles">
				<button type="button" class="sortable-handle" aria-label="Move Articles"></button>
				<span class="list-row-text">Articles</span>
			</li>
		</ul>
	</li>
	<li class="list-group-item sortable-item" data-id="pages">
		<button type="button" class="sortable-handle" aria-label="Move Pages"></button>
		<i class="bi bi-file-earmark-text" aria-hidden="true"></i>
		<span class="list-row-text">Pages</span>
	</li>
</ul>
```

## Tree

`data-sortable-depth="3"` on the outer list makes a tree, e.g. the categories of documents: the items move anywhere in it, also to another level. Every item has its `sortable-nested` list, an empty one when it has no children (it is hidden, the item is still a place to drop into).

- Over the middle of a row the dragged item goes into it, as its last child; over its upper or lower quarter before or after it (after an open item with children: before its first child; a closed one keeps its children, the item goes after it).
- An item goes only where it fits with all its children: on level 2 of a tree of 3 levels only an item with children without their own children. A move that does not fit is refused, the halves of the row decide then as in a list.
- `data-sortable-group` does not apply, a tree keeps its items. `data-id` and `serialize()` are the same, the `children` are the parents of the server.
- Keyboard: Up and Down move the item among its siblings (they stop at the end of its list), Right puts it into the item above it (its last child), Left out of its parent (after it). The live region tells the level too (`SortableList.messages.treeGrabbed`, `treeMoved`, with `{level}`).

```html
<ul class="list-group sortable" data-sortable-depth="3">
	<li class="list-group-item sortable-item" data-id="12">
		<button type="button" class="sortable-handle" aria-label="Move Quality"></button>
		<span class="list-row-text">Quality</span>
		<ul class="list-group sortable sortable-nested">
			<li class="list-group-item sortable-item" data-id="15">
				<button type="button" class="sortable-handle" aria-label="Move Audits"></button>
				<span class="list-row-text">Audits</span>
				<ul class="list-group sortable sortable-nested"></ul>
			</li>
		</ul>
	</li>
</ul>
```

## JavaScript

```js
import { SortableList } from 'compostrap'; // or 'compostrap/sortable'

SortableList.init();

document.addEventListener('change.bs.sortable', (event) => {
	const { item, from, to, oldIndex, newIndex } = event.detail;
	// e.g. send the new order: SortableList.serialize(list)
});
```

- `SortableList.init()` once; it listens on the document, so lists drawn later (an AJAX snippet) need nothing more.
- `change.bs.sortable` bubbles from the moved item after a drop that changed the order (not after a drop at the same place or a cancel).
- `SortableList.serialize(list)` gives the order as `[{ id: 'blog', children: [{ id: 'blog.articles' }] }, { id: 'pages' }]`.
- Keyboard: Space or Enter on a handle grabs the item, the arrows move it (at the end of a list into the next or the previous list of its group), Space or Enter drops it, Escape puts it back, Tab away drops it where it is. Escape also cancels a drag of the mouse.
- Screen readers hear every step from one polite status (`sortable-live`, `role="status"`), a moment after the step (`SortableList.announceDelay`, 300 ms), so the reading of the focused button does not swallow it and quick steps are read once. The texts are in `SortableList.messages` (`{item}`, `{position}`, `{count}`); the name of an item is its `data-sortable-label`, or the `aria-label` of its handle without the word Move, or its text.
- Steps without dragging (WCAG 2.2, 2.5.7 Dragging Movements: everything a drag does must be possible by a single click too): a button in an item with `data-sortable-move="up"` or `"down"` (in a tree also `"in"`, into the item above as its last child, and `"out"`, after its parent) moves the item one step, the same steps as the keyboard; like a drop it dispatches `change.bs.sortable` and is read. The usual place is the dropdown of actions of the row: when it opens, the steps that cannot be done are disabled, and after a step the focus is on its toggle again. `SortableList.move(item, direction)` and `SortableList.canMove(item, direction)` do the same from a script (e.g. buttons of your own, whose disabled state you keep).

  ```html
  <div class="dropdown ms-auto">
    <button type="button" class="btn btn-xs btn-icon btn-text" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Actions of Articles"><i class="bi bi-three-dots-vertical" aria-hidden="true"></i></button>
    <ul class="dropdown-menu dropdown-menu-end">
      <li><button type="button" class="dropdown-item" data-sortable-move="up"><i class="bi bi-arrow-up me-2" aria-hidden="true"></i>Move up</button></li>
      <li><button type="button" class="dropdown-item" data-sortable-move="down"><i class="bi bi-arrow-down me-2" aria-hidden="true"></i>Move down</button></li>
    </ul>
  </div>
  ```
- The items move by `moveBefore()` where the browser has it, so the focused button keeps its focus; elsewhere (Safari) the script gives the focus back.
- Forced colors (the high contrast of Windows): the dots of the handle keep their drawing in the color of a button, the focus, the place to drop and the grabbed item have a line in the color of the system.
- `SortableList.duration` is the time of the sliding of the other items (150 ms, 0 turns it off; nothing slides with reduced motion), `SortableList.scrollEdge` the distance from the edge of the window where it scrolls while dragging (48 px).

## Variables

`--sortable-handle-size`, `--sortable-handle-color`, `--sortable-place-bg`, `--sortable-place-line` (the tint and the line of the place and of a grabbed item) and `--sortable-indent` (the indent of a nested list) are set on `.sortable`.
