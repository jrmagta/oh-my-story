# Steps

Click a step card to open its panel on the right, anywhere but its title (which
renames the step if you can edit the map), or focus the card and press Enter.
The panel has three tabs:
**Details**, **Comments** and **History**. The address in the browser includes
the step, so you can send someone a link straight to it.

![The panel for step SHOP-9](../images/step-details.png)

## Details

- **Status** comes from the map's [workflow](../admin/workflows.md). It also
  shows at the top of the panel, next to the step's key.
- **Assignee** is any member of the workspace.
- **Estimate** is a number in the workspace's unit, such as points or days.
  Estimates add up on activities, objectives and releases, and in the map
  summary.
- **Labels** tag the step. Type to find a label, or to create a new one.
- **Placed in** says which release and activity the step is in.
- **Description** is Markdown. Choose **Edit**, then **Save**. You can paste or
  drop images straight into it; see [Comments, files and links](comments-and-files.md).
- **Attachments** lists the step's files.

Editors change the step's title by clicking it at the top of the panel, and its
colour from the **⋯** menu on its card. A step takes its activity's colour
unless it has its own; the colour runs along the top of the card and of the
panel.

**Delete step** is at the bottom of the panel. Deleting shows **Undo** for a
few seconds.

## Dependencies

Under **Dependencies**, **Blocked by** lists the steps that must be done first,
and **Blocks** the steps waiting on this one. **+ Add** finds a step by key or
title.

A step with dependencies shows a count next to its estimate. Click it to draw that
step's lines on the map, or turn on **Lines** to draw them all.

![Dependency lines between steps](../images/dependencies.png)

## On more than one map

A step can appear on several maps that use the same workflow, for example when
a piece of work serves two products. Under **On maps**, **+ Add to a map**
places it on another map, in an activity and release you choose. It is still
one step: a change on one map shows on all of them. **Remove from this map**
takes it off this map only.

## Comments and history

**Comments** holds the step's discussion; see
[Comments, files and links](comments-and-files.md).

**History** lists every change to the step and its comments: who did what, and
when.

![A step's history](../images/step-history.png){ width="360" }
