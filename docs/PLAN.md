# oh-my-story — development plan

A self-hosted user story mapping tool. Feature set modelled on Avion; visual design from the Oh My Story design system.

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

## Design

Reference of record: the **Oh My Story design system**, <https://claude.ai/artifact/Xo1e2bWKsbaMtxB12mwtuS> (tokens, brand book, components, and "Applying it to the app"). The app moved to it in #84; `docs/REDESIGN.md` records how, and where the app departs from it. The mock-ups in `docs/mockup/` are from the earlier blink182-inspired look and are kept as history only.

Paper-white and ink, with one warm colour, marigold, kept for the main action, the selection and the current release. Every token is in `web/src/app.css` as `--oms-<name>`, set per theme under `[data-theme="oms-light"]` and `[data-theme="oms-dark"]` and exposed to Tailwind (`bg-surface`, `text-ink-muted`, `border-line`, `shadow-pop` and so on). daisyUI's slots point at the same variables.

| Token | oms-light | oms-dark | Use |
|---|---|---|---|
| `canvas` | `#F6F5F1` | `#111214` | Page ground, the map |
| `surface` / `surface-raised` | `#FFFFFF` | `#18191C` | Panels, boxes, cards |
| `surface-sunken` | `#EFEDE7` | `#0C0D0F` | Release headers, alternate lanes, segmented controls |
| `line` | `#E3E1DA` | `#2C2E33` | Hairlines and card borders (`line-strong` for fields) |
| `ink` / `ink-muted` | `#17181C` / `#5E6068` | `#EDECE8` / `#A0A3AB` | Text |
| `brand` | `#F5B21B` | `#F5B21B` | Primary button, selection ring, current release, active tab |
| `focus` | `#1F5FD6` | `#7AA7FF` | Focus rings |
| `status-todo` / `-progress` / `-done` / `-blocked` | `#5E6068` / `#1F5FD6` / `#17703F` / `#C2362B` | `#A0A3AB` / `#7AA7FF` / `#5CCB8E` / `#FF8A7D` | Status chips, estimate rings, progress bars, dependency lines; each has a `-soft` tint |

Sizes: controls 36px (28px small), radius 6 / 8 / 12px and pills, a 52px top bar, 184px cards, a 480px details panel, spacing on a 4px scale. Type: Figtree for text and JetBrains Mono for keys and figures, both self-hosted (`@fontsource-variable`), so the app and `/help/` make no outside requests. Icons: Lucide (`lucide-react`), outline, 1.75 stroke.

How the app uses it:
- **Cards** are white with a 1px line border; a card's colour (objectives, activities, steps, from the eight swatches in `web/src/map/colours.ts`) is a 4px strip along its top, and an objective without one shows a grey strip. Titles show as typed.
- **Steps** show their key, an estimate pill ringed in the status colour (filled when done), a status chip with a glyph, counts and the assignee's avatar.
- **Releases** are lanes with a header: kicker, name, date, and "X of Y points done" with a bar.
- **Buttons** are sentence case: outline by default, marigold for the one main action, quiet (no border) for toolbar actions, red outline for danger.
- **Eyebrows** (11px uppercase, muted) label sections and table headers; nothing else is uppercase.
- **Status is never colour alone:** every status also has a name or glyph.

Rules: no raw hex in components (only the token block and `colours.ts`); text 4.5:1 on its ground in both themes, control borders and focus rings 3:1; every control shows the focus ring. The theme is stored in `localStorage` (`oms-theme`); with no saved choice it follows the system, else light.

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
| Avatars for personas and users: a generic avatar from an open-source set, or an uploaded image (#91) | next (see M7 below) |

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
| M6 | Jira sync | Jira Data Center sync (`docs/M6.md`, #73). Phase 1 (connection) built; paused before phase 2 until there's an account for the sync to act as |
| M7 | Avatars | Avatars for personas and users (#91; sketch below, phase plan in `docs/M7.md` when it starts) |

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
