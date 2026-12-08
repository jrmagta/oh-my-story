# oh-my-story — development plan

A self-hosted user story mapping tool. Feature set modelled on Avion; visual design inspired by blink182.com.

## Decisions

| Area | Decision |
|---|---|
| Backend | Go, single static binary, web app embedded |
| Database | PostgreSQL 16 |
| Realtime | v1. WebSocket fan-out driven by Postgres `LISTEN/NOTIFY`; presence; last-write-wins per field |
| Auth | OIDC (Entra ID / Keycloak / Okta) + local accounts |
| Frontend | React + TypeScript + Vite, TanStack Query, Zustand, React Router, dnd-kit, Tailwind CSS v4 + daisyUI v5 with two custom themes |
| Dev deploy | docker-compose: app, Postgres, Keycloak, Mailpit |
| Prod deploy | Helm chart: Deployment, Service, Ingress, HPA, migration Job; external Postgres or CloudNativePG. A `vX.Y.Z` tag publishes the image `ghcr.io/jrmagta/oh-my-story:X.Y.Z` and the chart `oci://ghcr.io/jrmagta/charts/oh-my-story` (`.github/workflows/release.yml`) |
| Data model | `docs/DATA_MODEL.md`. UUIDv7 ids, fractional-index ranks, per-workspace roles, invite-only sign-up, workspace-wide step keys with a server-unique project key (CHC-12) |
| Target devices | Desktop browser first. Phone and tablet layouts are not optimised; the map scrolls sideways and may be view-only there |
| Tests | Go tests against real Postgres, Playwright e2e |

## Design (from blink182.com)

Mock-up of record: `docs/mockup/map-v3.html`. Earlier attempts kept for reference: `map-leidos.html`, `map-v2.html`.

Brand colours, the same in both themes:

| Token | Value | Use |
|---|---|---|
| red | `#BA3636` | Blocked, destructive, blocked-step panel header |
| amber | `#FCB131` | Primary action, selection, in progress, alternate release band |
| green | `#549334` | Done, secondary action, active filter, first release band |
| ink | `#000000` | Nav bar, rings around circles, Unscheduled band |
| grey | `#8A8A93` | To do |

Two daisyUI themes, `blink-dark` and `blink-light`. The theme follows the system preference, and a toggle in the nav overrides it. Only surfaces change:

| Surface | blink-dark | blink-light |
|---|---|---|
| Canvas | `#1B1B1D` | `#FFFFFF` |
| Raised / header | `#141416` | `#F2F2F2` |
| Card | `#26262A`, 1px `#3A3A40` border | `#FFFFFF`, 2px `#1B1B1D` border |
| Text / muted | `#F2F2F2` / `#A1A1AA` | `#1B1B1D` / `#5F5F68` |
| Objective bar | `#F2F2F2` on dark | `#000000` on light |

Motifs:
- **Ringed circle:** a colour disc with a black ring and an outer ring in the same colour. Used for step estimates (coloured by status), map status totals and avatars.
- **Tricolour stripe** under the nav: green 16%, amber 49%, red 35%.
- **Colour-blocked release bands** with large uppercase names.
- Soft corners: 8px on buttons and fields, 10–12px on cards, menus and toasts; pills (personas, step keys) fully round. Buttons are sentence case and bold: solid amber for the main action, otherwise a quiet outline (a 1px border and a faint tint of the text colour, a little stronger on hover). Fields and floating controls have a 1px soft border (`#C9C9CF` light, `#4A4A52` dark). Headings, labels, the nav and objective titles stay uppercase; activity and step titles show as typed. (Changed from square corners and uppercase 2px-outline buttons, which read as dated and too contrasty.)
- Status is never colour alone: every status also has a text label.

Type: bold uppercase grotesk headings. The site uses Akzidenz-Grotesk Next, which is licensed; use self-hosted Archivo (OFL) at 600/700/800, with `word-spacing: .14em` on uppercase text.

## Features

Status: **in** (v1), **next** (planned to build next), **later**, **on hold** (waiting on a decision), **out**, **?** (undecided).

### Tier 0 — the map
| Feature | Status |
|---|---|
| Backbone of objectives and activities, with steps under activities (see below) | in |
| Release slices | in |
| Drag and drop across cells and releases | in |
| Step details: title, markdown description, status, assignee | in |
| Workspaces → Maps, members, roles | in |

### Backbone hierarchy

Every map has the same three levels (decided after M1, replacing the choice of 3 or 4):

| Level | What it is | Jira Data Center (future sync) |
|---|---|---|
| Objective | Top of the backbone; a colour and the personas it serves | Not synced |
| Activity | One or more under each objective; a colour, or its objective's when it has none (and its steps', when they have none) | Initiative (Advanced Roadmaps) |
| Step | A card under an activity, in a release: key (`PREFIX-n`), title, description, status, assignee, estimate | Epic, with the activity's Initiative as its Parent Link |

Objectives and activities are one ordered tree of nodes with a `level`. Steps are separate rows placed in an (activity, release) cell. Each node and step carries a nullable external reference (system, key, URL), so sync can be added later without a migration that changes the data's shape.

### Tier 1 — planning essentials
| Feature | Status |
|---|---|
| Estimates with roll-ups | in |
| Personas linked to objectives | in |
| Comments | in |
| Labels / tags | in |
| Filter and highlight | in |
| Search | in |
| Zoom out / collapse / focus a release | in |
| Clone map | out |
| Read-only public share link | in |
| PDF/PNG export | in |
| CSV import/export | out |

### Tier 2 — Avion differentiators
| Feature | Status |
|---|---|
| Real-time editing and presence | in |
| Dependencies / blockers drawn on map | in |
| Linked maps (step in several maps) | in |
| Roadmap view synced with map | in |
| Custom status workflows | in |
| Comment-only viewer role | in |
| Saved, shareable filtered views | in |
| Attachments (steps, objectives, activities, comments; inline images) | done (M5) |
| Objective and activity details: description, files, comments and their own history; opened by clicking the card | done |
| Link attachments: a URL and optional title on steps, objectives and activities, listed with their files and counted on the card | done (#75) |
| Figma embeds: a live preview in the panel for Figma links. Needs `figma.com` allowed in an iframe CSP; each viewer sees it only if their Figma account can open the file; offline installs and share links show the plain link | on hold |
| Activity / audit history | in |
| Avatars for personas and users: a generic avatar from an open-source set, or an uploaded image (#91) | next, after M6 (see M7 below) |

### Tier 3 — integrations
| Feature | Status |
|---|---|
| Public REST API + outbound webhooks | in |
| Jira Data Center sync (mapping above; plan in `docs/M6.md`, #73) | later |
| Azure DevOps, GitHub, Linear, Trello | on hold |
| Mattermost notifications | on hold (`docs/M4.md`) |
| Slack / Teams notifications | on hold |

## Architecture choices driven by scope

- **One change-event log.** Every mutation appends a row to `events` (actor, entity, before/after) in the same transaction, then `NOTIFY`. That single table feeds real-time sync, audit history, webhooks and Mattermost.
- **Steps are separate from where they sit on a map.** A `placements` table (step, map, activity, release, rank) lets one step appear in several maps (linked maps) without copying it.
- **Statuses are data, not an enum,** so custom workflows and Jira status mapping need no schema change.

## Milestones (proposed)

| # | Milestone | Contents |
|---|---|---|
| M0 | Foundations | Repo layout, Go server, migrations, docker-compose (Postgres, Keycloak, Mailpit), local + OIDC auth, workspaces and roles (incl. comment-only), CI, Helm skeleton |
| M1 | The map | Backbone of 3 or 4 levels, releases, stories, drag and drop, story details, custom statuses, event log, real-time sync and presence, audit history |
| M2 | Planning | Estimates and roll-ups, personas, labels, comments and @mentions, search, filter and highlight, saved views, zoom/collapse/focus |
| M3 | Sharing | Public share links, PDF/PNG export, roadmap view |
| M4 | Connected | Dependencies, linked maps, REST API with tokens and OpenAPI, webhooks, Mattermost (on hold) |
| M5 | Attachments | Files on steps, objectives, activities and comments, stored in Postgres (10 MB a file, any type); inline images in descriptions and comments; counts on cards (`docs/M5.md`) |
| Link attachments | | Done (#75) |
| On hold | | Figma embeds; Mattermost (M4), Slack and Teams notifications; Azure DevOps, GitHub, Linear and Trello |
| M6 | Jira sync | Jira Data Center sync (`docs/M6.md`, #73) |
| M7 | Avatars | Avatars for personas and users, after M6 (#91; sketch below, phase plan in `docs/M7.md` when it starts) |

## M7 — Avatars (sketch, #91)

Personas and users get a picture: a generic avatar from an open-source set, or an image they upload. It replaces the initials discs wherever people and personas show: the top bar, presence, members, assignees, comments, history, and persona badges on objectives.

**Generic avatars: [DiceBear](https://www.dicebear.com/) (recommended).** Its code is MIT, and many of its styles are CC0, so they need no attribution: Notionists, Lorelei and Open Peeps among them. Only CC0 styles are offered, and each style's licence is checked when it is added. The `@dicebear/core` library and the style packages draw the SVG in the browser from a style and a seed, so nothing is fetched from outside and offline installs keep working. A choice is stored as `{style, seed}`, not as an image. A person or persona with no choice gets a generated default from their id, or initials, whichever the user prefers.

**Uploaded images.** PNG, JPEG or WebP, up to 2 MB, stored in Postgres like attachments (M5). The server decodes the image, crops it square, re-encodes it at 256 px (which drops metadata such as GPS) and serves it as an image. SVG uploads are refused, since an SVG can carry script.

**Who sets them.** Each user sets their own in a profile menu. Editors set persona avatars where personas are edited. Admins can clear a user's uploaded image.

**To settle when M7 starts:**
- Which CC0 styles to offer, and the default for people without a choice: generated or initials.
- Whether Keycloak users take their `picture` claim when they have no choice of their own.
- Whether share links show persona avatars (they already hide assignees).
- The size limit, and whether a size other than 256 px is needed for any surface.
