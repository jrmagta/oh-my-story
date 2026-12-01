# Workflows

A workflow is the list of statuses a map's steps move through. Every workspace
starts with a **Default** workflow: To do, In progress, Blocked and Done.

![The Workflows page](../images/workflows.png)

## Categories

Each status belongs to a **category**: to do, in progress, blocked or done.
The category decides how the status counts:

- progress bars and the map summary count steps by category;
- a release is **Late** when its date has passed and it has steps not in a
  done category;
- the default colour of a status comes from its category, and a blocked step's
  panel turns red.

So you can name statuses however your team likes (say, "In review" or
"Waiting on design") and the map still knows how to count them.

## Editing a workflow

Admins can:

- rename a workflow by clicking its name;
- add a status under **New status**, with its category;
- change a status's colour, name or category;
- reorder statuses with **↑** and **↓**;
- delete a status. Its steps need somewhere to go, so you pick a status to
  **Move its steps to**.

**New workflow** creates another workflow, starting with the four default
statuses.

## Choosing a workflow for a map

When a workspace has more than one workflow, **New map** asks which one the map
uses. It can't be changed later. A step can only be [placed on other
maps](../maps/steps.md#on-more-than-one-map) that use the same workflow.
