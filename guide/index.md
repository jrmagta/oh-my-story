# Oh My Story

Oh My Story is a self-hosted tool for user story mapping. A story map lays out
what people do with your product from left to right, and the work to support it
from top to bottom, cut into releases.

![A story map with three objectives, five activities and two releases](images/map.png)

## How a map is built

Every map has the same three levels:

| Level | What it is | Example |
|---|---|---|
| **Objective** | A goal someone has. The top row of the map. | Buy |
| **Activity** | Something they do toward that goal. One or more under each objective. | Pay |
| **Step** | A piece of work under an activity, placed in a release. Each step has a key such as `SHOP-9`. | Pay by card |

Objectives and activities make up the **backbone**. Below the backbone, each
**release** is a horizontal band. A step sits in the cell where its activity
meets its release, or in **Unscheduled** at the bottom.

## Where to start

- New to Oh My Story? Read [Getting started](maps/getting-started.md), then
  [The map](maps/the-map.md).
- Setting up a workspace for your team? Start with
  [Members and roles](admin/members.md).
- Writing a script or integration? See
  [API tokens and webhooks](admin/integrations.md) and the
  [API reference](api/index.html).

This guide also comes with Oh My Story: the **?** button in the top bar opens
the copy on your own server, at `/help/`, which matches the version you run.
