# The map

![The Online shop map](../images/map.png)

The header shows the map's name and a one-line summary: how many objectives,
activities and steps it has, and their total estimate. Click the summary to
see steps by status and each release's progress.

![The map summary](../images/summary.png){ width="420" }

Editors rename the map by clicking its name.

## Building the backbone

- **+ Add objective**, at the end of the top row, adds an objective. Type its
  name and press ++enter++; the box stays open for the next one. ++escape++
  closes it.
- **+ Add activity**, under it, adds an activity to the last objective. An
  objective with no activities yet has its own **+ Add activity**.
- To add an objective or activity next to another, hover over the card and
  use the **+** on its left or right edge.
- To rename a card, click its title (or focus the card and press F2), type,
  and press Enter; Escape keeps the old title. A drag that starts on the title
  still moves the card.
- Each card's **⋯** menu has **Details**, **Rename**, **Colour…** and
  **Delete**; objectives also have **Personas…**, and activities **Collapse**.

![The menu on an activity card](../images/card-menu.png){ width="260" }

Deleting a card shows **Undo** for a few seconds.

See [Objectives and activities](backbone.md) for colours, personas and the
details panel.

## Releases

Each release is a lane across the map. Its header shows the name, the target
date, and how much is done ("13 of 26 points done", or steps when nothing is
estimated) with a progress bar. The first release with work left is marked
**Current release**. Steps with no release sit in **Unscheduled**, marked
**Not planned**.

- **Add release**, below the last lane, adds one.
- Click the date to set or clear the target date.
- The band's **⋯** menu has **Rename** and **Delete**. Deleting a release moves
  its steps to **Unscheduled**.
- The arrow before the name folds a lane away. **Focus** shows only that release; **Show all**
  brings the rest back.

## Steps

**Add step** in a cell (it shows when you point at the cell) adds a step to that activity and release. Type a title
and press ++enter++ to add it and start the next; ++escape++ stops.

A step card shows its key and estimate along the top, then its title and
labels, then its status, counts of files and comments, and its assignee. The
estimate is ringed in the status colour, and filled in once the step is done.
A count next to the estimate means the step has dependencies; it is red while
the step is blocked (see [Steps](steps.md#dependencies)).

Click a step to open its panel; see [Steps](steps.md). A click on the title
renames the step instead, if you can edit the map.

## Moving things

Drag a step to another cell, release or position. Drag objectives, activities
and releases to reorder them. With the keyboard, focus a card, press ++space++
to pick it up, move with the arrow keys, and press ++space++ again to drop it
(++escape++ cancels).

If someone else changed a step while you were dragging it, you are told, so
you can check their change.

## Getting around

The controls in the bottom-right corner zoom the map out and in (the
percentage between them resets to 100%), fit the whole map on screen, and show
or hide the minimap. Click or drag on the minimap to move around.

- ++ctrl+plus++, ++ctrl+minus++ and ++ctrl+0++ zoom; so does ++ctrl++ with the
  mouse wheel.
- Drag an empty part of the map to pan.
- **Full**, **Compact** and **Titles**, at the top right, change how much
  each card shows.
- **Lines** draws an arrow from each step to the steps it blocks.

These settings, and which lanes and activities are folded, are remembered in
your browser for each map. They don't change the map for anyone else.

## Working together

Changes appear for everyone with the map open, as they happen. The avatars in
the header show who else is looking at the map.

**History**, after **Map** and **Roadmap** in the top bar, opens a feed of
recent changes to the map beside it; click it again to close the feed.
Each step, objective and activity also has its own **History** tab.

![The map in the dark theme](../images/map-dark.png)
