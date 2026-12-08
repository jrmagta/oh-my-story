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

Each release is a coloured band across the map, with its name, target date,
step count, total estimate and a progress bar.

- **+ Add release**, below the last band, adds one.
- Click the date to set or clear the target date.
- The band's **⋯** menu has **Rename** and **Delete**. Deleting a release moves
  its steps to **Unscheduled**.
- **▾** folds a band away. **Focus** shows only that release; **Show all**
  brings the rest back.

## Steps

**+ Step** in a cell adds a step to that activity and release. Type a title
and press ++enter++ to add it and start the next; ++escape++ stops.

A step card shows its title, labels, status, key and estimate. The ringed
circle is the estimate, coloured by status. Small marks show comments and
files, and a red mark means it has dependencies (see
[Steps](steps.md#dependencies)).

Click a step to open its panel; see [Steps](steps.md).

## Moving things

Drag a step to another cell, release or position. Drag objectives, activities
and releases to reorder them. With the keyboard, focus a card, press ++space++
to pick it up, move with the arrow keys, and press ++space++ again to drop it
(++escape++ cancels).

If someone else changed a step while you were dragging it, you are told, so
you can check their change.

## Getting around

The controls in the bottom-right corner zoom the map (**−**, **+**, the
percentage resets to 100%), **Fit** the whole map on screen, and show or hide
the **Minimap**. Click or drag on the minimap to move around.

- ++ctrl+plus++, ++ctrl+minus++ and ++ctrl+0++ zoom; so does ++ctrl++ with the
  mouse wheel.
- Drag an empty part of the map to pan.
- **Full**, **Compact** and **Titles**, at the top right, change how much
  each card shows.
- **Lines** draws an arrow from each step to the steps it blocks.

These settings, and which bands and activities are folded, are remembered in
your browser for each map. They don't change the map for anyone else.

## Working together

Changes appear for everyone with the map open, as they happen. The avatars in
the header show who else is looking at the map.

**History**, after **Map** and **Roadmap** in the top bar, opens a feed of
recent changes to the map beside it; click it again to close the feed.
Each step, objective and activity also has its own **History** tab.

![The map in the dark theme](../images/map-dark.png)
