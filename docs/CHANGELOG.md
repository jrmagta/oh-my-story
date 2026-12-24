# Changelog

Releases are tags `vX.Y.Z` on `main`. Each one publishes the image `ghcr.io/jrmagta/oh-my-story:X.Y.Z` (also `:X.Y` and `:latest`) and the chart `oci://ghcr.io/jrmagta/charts/oh-my-story` version `X.Y.Z` (`.github/workflows/release.yml`). The tag sets the chart's version and appVersion, so `Chart.yaml` is not bumped by hand. There are no GitHub Release pages; this file is the record.

## v0.9.1 — 2026-12-24

Fixes for changes made at the same moment, and for live updates. No migrations, API changes or new settings.

**Fixes**
- When two people changed two different maps at the same moment, and the maps shared a step or were joined by a dependency, one change could fail with an error and not be saved. Both are now saved (#119).
- Live updates could miss a change when the map reload it needed failed, for example on a brief network error. The change is no longer skipped, and the reload is tried again until it works (#117).
- A browser already watching a map when a server's live feed started, just after a restart, could miss changes. It now reloads the map (#116).

**Development**
- The event log's ordering and the locking that keeps dependencies free of loops are model-checked with TLA+ (`make model`, also a CI job), and tests race the real server (#115; `docs/VERIFICATION.md`).

## v0.9.0 — 2026-12-10

Avatars for people and personas (M7, #106).

**Your avatar** (#110, #112)
- **Avatar…** in the account menu opens a chooser. Pick a drawn avatar in one of six styles (Notionists, Notionists Neutral, Open Peeps, Pixel Art, Shapes, Rings; **Shuffle** draws more), upload a picture, or go back to initials with **Use initials**.
- Drawn avatars are made in the browser with DiceBear 9.4.3, bundled with the app and loaded on first use, so nothing is fetched from another site.
- An uploaded picture is a PNG, JPEG or WebP of up to 2 MB. The server crops it to a 256 px square, turns phone photos upright and saves it again without metadata such as location. GIF and SVG are refused. Anyone signed in can see it.
- Your avatar shows in the top bar, beside your comments, on cards assigned to you, in Members and in who is on a map. Anyone without one keeps their initials.
- Admins can take away a member's uploaded picture with **Remove picture** in Members.

**Persona avatars** (#111, #112)
- Editors give a persona a drawn avatar or a picture from the Personas page; **Use colour dot** goes back to the dot. It shows on the persona's chips on objectives, live on open maps and on share links. A persona's picture can be seen by the workspace's members and through share links to its maps.

**API**
- `PUT /api/me/avatar`, `POST /api/me/avatar/image`, `PUT` and `POST …/personas/{id}/avatar(/image)`, `DELETE …/members/{userId}/avatar/image`, `GET /api/avatars/{id}` and `GET /api/shared/{token}/avatars/{id}`.
- `avatar` is on users, members, presence and personas, and `authorAvatar` on comments: `{style, seed}`, `{image}` or null.
- Migrations 0022 to 0024 add `users.avatar`, `personas.avatar` and `avatar_images`, and drop the unused `users.avatar_url`.

**Guide** (#113)
- Getting started, Personas and labels, and Members and roles cover avatars, with new screenshots.

## v0.8.0 — 2026-12-10

A banner for deployments that need one, workspaces can be deleted, and card menus open over the map.

**Banner** (#108; #109)
- A deployment can set `OMS_BANNER_TEXT` (chart value `banner.text`) to show one line, up to 200 characters, in a slim red bar with white centred text at the top and bottom of every page: the app, sign-in, share links and the guide at `/help/`. The bars are 15px high and the same in both themes. Empty: no bars.
- The server writes the bars into the pages it serves, so they show before the app loads. The map, the details panel, toasts and card menus stop at the bars.

**Workspaces** (#101; #102)
- An owner can delete a workspace from Settings, by typing its name to confirm. Its maps, steps, files, comments, share links and everything else go with it.

**Fixes** (#103; #104)
- A card's ⋯ menu opens over the map: the add buttons behind it no longer show through, and a menu near the window's edge stays inside the window.

**Planning**
- M6, the Jira sync, is paused after its first phase, as there is no Jira service account to sync as (#73; #105). Settings → Jira stays.
- M7, avatars for people and personas, is planned in `docs/M7.md` (#106; #107).

## v0.7.0 — 2026-12-09

A new look: the app and its guide move to the Oh My Story design system. Cards are renamed by clicking their title.

**Design system** (#84; #86, #95, #96, #97, #98)
- Paper-white and ink, with marigold kept for the main action, the selection and the current release. Figtree for text and JetBrains Mono for keys and figures, both served by the app. A new logo and favicon. Two themes, `oms-light` and `oms-dark`; a saved light or dark choice carries over. With no saved choice the app follows the system, and opens light if the system has no preference.
- A light 52px top bar replaces the black nav and its stripe. It has the logo, the workspace (and on a map, the map's name and its **Map**, **Roadmap** and **History** views), search (also opened with `/`), help, the theme toggle and your avatar. **History** replaces **Activity** in the map's menu.
- Buttons and fields are sentence case, in one style: outline, marigold for the main action, quiet, and red for danger. Menus close with Escape and put focus back where it was. Error toasts stay until dismissed.
- Settings, Members, Workflows, Personas, Labels, Webhooks, Jira and API tokens are one centred column. Sign-in, invite and reset share one layout.
- Avatars are initials on a colour picked from the person, in place of the ringed discs.
- **The map:**
  - Step cards show the key and estimate along the top, then the title (up to three lines), labels, status, counts and the assignee. The estimate is a pill ringed in the status colour, filled when done. Status is a chip with a glyph.
  - A step's dependency count sits by its estimate, red while blocked, and still turns its lines on and off. Lines are thinner.
  - Releases are lanes. Each header shows the name, date and "X of Y points done" with a bar, and the first release with work left is marked **Current release**. The map's own total shows in its header.
  - A selected card has a marigold ring. A dragged card tilts, and the cell under it turns pale marigold. Add buttons are dashed outlines ("Add release", "Add step"). The zoom controls are one floating group, and the minimap draws cards in their colours.
- **Panels:** the details panel for steps, objectives and activities, and the History panel, are 480px wide (they were 360px) and slide in from the right. The header shows the key and status over the title, and the card's colour runs along the top. Properties are a two-column list. Comments show the author's avatar. On the roadmap, release headers match the map's, and **Late** is a red chip.
- The user guide, and its copy at `/help/`, take the same look and new screenshots. It still makes no outside requests.

**Cards** (#87, #88, #93, #99)
- Objective titles show as typed (they were uppercase).
- Editors rename an objective, activity or step by clicking its title text, or pressing F2. A click elsewhere on the card, or Enter, opens its details. A drag still starts anywhere on the card.
- Cards keep a white ground and show their colour as a thin strip along the top edge, instead of filling with it. An objective with no colour shows a grey strip.
- Avatar initials are centred.

**Planning**
- M7, avatars for personas and users, is sketched in `docs/PLAN.md` (#91).

## v0.6.0 — 2026-12-04

Jira Data Center: connecting a workspace, the first phase of the sync (M6, `docs/M6.md`).

**Jira connection** (#73, #81)
- Workspace admins connect the workspace to Jira Data Center in Settings → Jira, with the Jira URL and a service account's personal access token. The URL must be `https://` and can include a context path such as `/jira`.
- Saving tests the connection. The check shows the Jira version, the account the token belongs to, and the fields and issue types the sync will use: Epic Name, Parent Link and Story Points, and the Initiative and Epic issue types. Anything missing shows as a warning. **Test connection** runs the check again. **Field overrides** pick a different custom field id when the one found is wrong.
- The token is stored encrypted (AES-256-GCM) and is never shown or returned again. Changing the URL means entering the token again.
- Requests to Jira are limited to 5 a second for each workspace. When Jira answers 429 or 503, the request waits for Retry-After and tries again.
- No sync yet: that comes in later phases.

**Deploying**
- The server only keeps a Jira token when `OMS_JIRA_ENCRYPTION_KEY` is set to 32 random bytes in base64 (`openssl rand -base64 32`). In the chart, set `jira.encryptionKey`, or add `jira-encryption-key` to `existingSecret`. Without the key, Settings → Jira says the server isn't set up for it. If the key changes, the token has to be entered again.
- If Jira's certificate comes from a private CA, `caBundle.existingSecret` already covers it.
- API: `GET`/`PUT`/`DELETE /api/workspaces/{slug}/jira` and `POST …/jira/test`, for admins signed in with a session.

## v0.5.0 — 2026-12-04

Link attachments.

**Links** (#75, #76)
- Steps, objectives and activities take links: a full `http://` or `https://` address (up to 2048 characters) and an optional title. They're listed above files in the Attachments section and open in a new tab. Other kinds of address, such as `javascript:` or `file:`, are refused.
- The paperclip count on a card includes links as well as files.
- Delete has Undo. Adding, deleting and restoring a link appear in the history and live in other browsers, and send the webhook events `link.create`, `link.delete` and `link.restore`.
- Share links show the links of their own map, without saying who added them.
- API: `GET`/`POST …/steps/{id}/links` and `…/nodes/{id}/links`, `DELETE …/links/{id}` and `POST …/links/{id}/restore`. Steps and nodes have a `linkCount` field. The user guide page is now "Comments, files and links".

## v0.4.0 — 2026-12-02

A user guide, for people using maps and workspace admins.

**User guide** (#66, #67)
- Published on GitHub Pages at https://jrmagta.github.io/oh-my-story/, with screenshots and a Redoc API reference built from `api/openapi.yaml` at `api/`.
- The server also serves its own copy at `/help/`, matching its version, and a **?** in the top bar opens it. It makes no outside requests, so it works offline and on internal-only networks. It runs under its own Content Security Policy, which allows the inline scripts and styles the guide needs; the app's policy is unchanged.
- The image builds the guide in two new stages, so the binary grows by about 7 MB. Local builds run `make help` before `make build`; without it, `/help/` says the guide isn't built.

## v0.3.0 — 2026-12-01

**Map** (#64)
- An activity without a colour of its own shows its objective's, and so do its steps. In an activity's colour menu the reset option is "Objective colour". A new activity copies only its left sibling's own colour, in the same objective.
- Activity titles show as typed; objective titles stay uppercase.
- A dashed "+ Add activity" placeholder under "+ Add objective" adds to the end of the last objective.
- A backbone card's ⋯ menu sits over its corner instead of taking room from the title.

**Fixes** (#64)
- Card titles no longer split words to fit beside the ⋯ menu ("NOTIFICATIO / NS"), and objective titles are uppercase again (both regressions from v0.2.0's click-to-open cards). Long words break only when they fit no line.
- Rename fields have contrast again on cards, release bands and panel headers in both themes.
- Workflows: changing a status's category or colour now saves; before, every change saved the old value.
- Pressing Escape right after Enter while adding objectives or activities no longer reopens the field.

## v0.2.1 — 2026-12-01

Helm chart only; the app is the same as v0.2.0.

- `caBundle.existingSecret` (or `existingConfigMap`) trusts extra CA certificates from an existing Secret or ConfigMap, for a Keycloak or Postgres with a private CA. It is mounted at `/etc/oms-ca` in the app and the migration Job and added to the image's public roots with `SSL_CERT_DIR` (#62; `docs/DEPLOY-ARGOCD.md`, step 2).

## v0.2.0 — 2026-11-22

Attachments (M5), details for objectives and activities, and a softer look.

**Attachments** (`docs/M5.md`, #51–#54, #56, #57)
- Files on steps, objectives, activities and comments, stored in Postgres. Up to 10 MB a file (`OMS_ATTACHMENT_MAX_MB`, chart value `attachments.maxMB`); any type. The type is sniffed from the bytes, and only PNG, JPEG, GIF and WebP are shown in the browser; everything else downloads.
- Drop files on a panel or use Add files: per-file progress, a list with thumbnails, a full-size image viewer, and delete with Undo. Cards show a paperclip count.
- Images pasted or dropped into a description or comment upload and appear inline (`![name](attachment:<id>)`). Pasted screenshots are named `Pasted image <date time>.png`.
- Files on a comment being written are drafts, visible only to their uploader, until the comment is posted. A sweeper in each server deletes drafts older than a day and purges files deleted more than 30 days ago.
- Share links show the files and inline images of their own map, without uploader names.
- History, live updates and webhooks (`attachment.create`, `.delete`, `.restore`) carry file metadata, never the bytes.
- Deploy: the chart sets an ingress-nginx `proxy-body-size` at twice the limit; the LAN Caddyfile caps bodies at 20 MB. `docs/DEPLOY-ARGOCD.md` covers database size, cleanup, backups and memory.

**Objectives and activities** (#56, #58, #59)
- Clicking an objective or activity opens a details panel, like a step's (`?node=` in the URL): title, Markdown description, files, comments and its own history.
- Comments on objectives and activities work like comments on steps: threads, replies, resolve, @mentions with email, and files. Counts on a card are its own, never rolled up from its steps.
- A card's history is its own changes, files and comments. A step's history now includes its comments too.
- Webhook consumers: a `comment.*` event on an objective or activity has `nodeId` set and `stepId` null.

**Map and look** (#50, #55)
- Step cards take a colour, defaulting to their activity's.
- Dependencies show as a small mark on the card that toggles that step's lines.
- Labels have no colour: plain grey chips.
- Softer UI: rounded buttons and fields, 1px borders, sentence-case outline buttons that tint on hover, a rounded toast and a narrower estimate field (`docs/PLAN.md`, Design).

**Upgrading:** migrations `0015` to `0019` run in the migration Job as usual. Behind a proxy other than the chart's ingress-nginx, allow request bodies of at least the file limit plus 1 MB.

## v0.1.0 — 2026-11-22

The first tagged release: M0 to M4 (see `docs/M0.md` to `docs/M4.md`), without M4's Mattermost phase.
