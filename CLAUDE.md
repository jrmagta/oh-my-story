# oh-my-story

Self-hosted user story mapping tool. The nav logo reads "Oh My Story". Features modelled on Avion; look and feel from the Oh My Story design system (summarised and linked in the Design section of `docs/PLAN.md`; light and dark themes, `oms-light` and `oms-dark`).

`docs/PLAN.md` is the source of truth for stack decisions, design tokens, feature scope (in / later / out), the backbone hierarchy and Jira mapping, and milestones. Update it when a decision changes.

`~/git-repos/featmap` is a Featmap fork kept as reference only (Go + React story mapper). Don't build on its code.

## Status

M0 to M5 and M7 done (see `docs/M0.md` to `docs/M5.md` and `docs/M7.md`; API contract in `docs/API.md` and `api/openapi.yaml`), except M4's Mattermost phase, which is on hold while the user decides whether they need it (its plan is in `docs/M4.md`; do not start it unasked). Along the way: map navigation (zoom, pan, minimap), Keycloak users (names from Keycloak, Add from Keycloak in Members; `docs/SSO.md`), and a LAN stack with HTTPS, its own Keycloak and certificate sign-in (`docs/LAN.md`).

M5 is attachments (`docs/M5.md`): files on steps, objectives, activities and comments, stored in Postgres (`attachments` and `attachment_data`, 10 MB a file via `OMS_ATTACHMENT_MAX_MB` / the chart's `attachments.maxMB`, any type, only raster images served inline). Images pasted or dropped into descriptions and comments are saved as `![name](attachment:<id>)`, which the web app resolves to the workspace or share-link URL. Files for a comment being written are drafts until posted; a sweeper in each server deletes stale drafts and purges files deleted over 30 days ago. Share links can read the files of their own map.

Since M5:
- Step cards take their own colour (default: their activity's), set like objective and activity colours. An activity without a colour of its own shows its objective's (`nodeColour` in `web/src/map/layout.ts`). Cards show their colour as a thin strip along the top edge rather than a fill (#93); an objective with none shows a grey strip.
- Objective and activity titles show as typed (objectives were uppercase until #87). A backbone card's ⋯ menu sits over its corner rather than taking room from the title, and an "+ Add activity" placeholder sits under "+ Add objective".
- Dependencies show as a small mark on the card that toggles that step's lines, instead of a "Blocked by" label.
- Labels have no colour (grey chips).
- The UI is softer: rounded buttons and fields, 1px borders, and sentence-case outline buttons. The design rule in `docs/PLAN.md` was changed to match.
- Objectives and activities open a details panel when clicked, as steps do (`?node=` in the URL). For editors a click on a card's title text renames it in place (F2 from the keyboard, #88); a click elsewhere on the card, or Enter, opens the panel; a drag still starts anywhere, title included. It has a description, files, comments and its own history; counts show on the card. Comments belong to a step or a node.
- Step history includes the step's comments.
- A deployment can set `OMS_BANNER_TEXT` (chart: `banner.text`) for a slim red bar with that text at the top and bottom of every page, `/help/` included (#108). The server writes the bars into the HTML (`web/web.go`); `--oms-banner-height` in `app.css` is 0 without them, and layouts that fill the window subtract it. e2e runs with a banner on.
- Avatars, M7 in `docs/M7.md` (#106, done): people (from **Avatar…** in the account menu) and personas (on the Personas page, by editors) get a DiceBear avatar drawn in the browser (`web/src/avatars.ts`, six styles, 9.4.3 pinned, each loaded on first use) or an uploaded picture (`internal/avatarimg`: PNG/JPEG/WebP up to 2 MB, cropped to 256 px, EXIF orientation applied, re-encoded). `users.avatar` and `personas.avatar` hold `{style, seed}` or `{image}`; images are in `avatar_images` (a persona's carries its workspace). The app resolves `{image}` through `AvatarImageURL` (`/api/avatars/{id}`, or the share link's). Admins can remove a member's uploaded picture in Members. No avatar: initials, or a persona's colour dot.
- Link attachments (#75): steps, objectives and activities carry links (`links` table: http/https URL and optional title), listed above files in the Attachments section and counted with files on the card's paperclip (`linkCount`). Events, history, webhooks (`link.*`) and share links like files.

The app and the guide follow the Oh My Story design system (#84, done; how and where the app departs from it in `docs/REDESIGN.md`).

Jira Data Center sync, M6 in `docs/M6.md` (#73), is paused: there's no Jira service account, and the owner doesn't want the sync to act as their own user (options on #73; do not resume it unasked). It maps activities ↔ Initiatives and steps ↔ Epics, started from the map. Phase 1 (connection) is built and stays in the app: `internal/jira` (REST v2 client, 5 requests a second per workspace, Test connection, AES-GCM sealing of the token under `OMS_JIRA_ENCRYPTION_KEY`), a fake Jira in `internal/jira/jiratest` (served for e2e by `cmd/fake-jira` on 127.0.0.1:18090, which `make e2e` builds), `jira_connections`, and Settings → Jira. On hold: Figma embeds, notifications (Mattermost, Slack, Teams) and integrations other than Jira.

The map model is objectives › activities › steps. Objectives and activities are backbone `nodes` (title, description, colour; files, comments and history like steps); steps are cards (key, title, description, status, assignee, estimate, colour) placed in an (activity, release) cell. M0/M1 docs predate this and call steps "stories" (see the remodel note in `docs/M2.md`).

Dev machine: Go is at `~/.local/go/bin` and Node at `~/.nvm/versions/node/v24.14.0/bin`, neither on PATH (pass `GO=~/.local/go/bin/go` to make, and prepend the Node directory to PATH for `make build`/`make e2e`). Containers run on podman. `make up` starts the dev stack; `make lan LAN_HOST=toodee.jrmagta.home` starts a separate try-out stack (or `make lan-services` once, then `make lan-app` to rebuild just the app) (`deploy/lan`, see `docs/LAN.md`): HTTPS on 127.0.0.1:8443 (8090 redirects), its own Keycloak with certificate sign-in on 127.0.0.1:18444 (Windows forwards LAN port 8444 there), Mailpit on 127.0.0.1:8026, and a test PKI in `~/.local/share/oh-my-story/lan-pki` (shared by all checkouts, not in git); Windows forwards ports 80, 443 and 8444 for the home network; `make test` and `make e2e` need it running. Playwright's Chromium needs `libgbm`/`libdrm`, which this machine lacks: run e2e with `LD_LIBRARY_PATH` pointing at extracted copies of those libs (`dnf download mesa-libgbm libdrm`, then `rpm2archive - < x.rpm | tar xz` in an empty directory; there is no `cpio`), or install them (`sudo dnf install mesa-libgbm libdrm`).

## Working in this repo

- **Every requested change starts as a GitHub issue**, for auditability (#69). Before starting work, open an issue (`gh issue create`):
  - Quote the request in the owner's words, and say what will change.
  - Label it `bug`, `enhancement` or `documentation`.
  - Add decisions to the issue as comments as they're made, including answers to questions.
  - One issue per request. A request that grows into phases keeps one issue, and each phase's PR links it.
  - Each PR says `Closes #N` in its description, or `Part of #N` for all but the last phase, so merging closes the issue.
  - After merging, comment on the issue with what shipped: PRs, and the release tag once there is one.
  - Questions that change nothing (explanations, how-tos) don't need an issue.
- **Changes ship as PRs.** One PR per phase or feature, merged with a merge commit after CI passes (`gh pr merge N --merge`). Then update the LAN stack: `make lan-app LAN_HOST=toodee.jrmagta.home`, plus `podman restart oh-my-story-lan-proxy-1` if `deploy/lan/Caddyfile` changed.
- **Stacked PRs:** don't squash, and don't force-push. Before merging the bottom PR, retarget the PRs above it to `main` (`gh pr edit N --base main`). GitHub closes a PR whose base branch is deleted, and a closed PR can't be retargeted until that branch is pushed back.
- **CI** runs gofmt, `go vet`, staticcheck, the Redocly lint of `api/openapi.yaml`, Go tests, e2e and `helm lint --strict` on each `ci/` values file. `TestOpenAPICoversRoutes` and `TestOpenAPISchemasMatchStructs` fail until a new route or JSON field is in `api/openapi.yaml`.
- **e2e specs:**
  - Each spec creates its own workspace. Project keys are unique across workspaces, so give each one a distinct `keyPrefix`.
  - Card buttons carry the card's name ("CHC-1 Title", "activity Pay"), and so do their ⋯ buttons ("Actions for …") and count buttons ("2 files on …"), so select cards with `exact: true` or an anchored regex. To open a step's panel, click its card's top row (`click({ position: { x: 12, y: 10 } })`) or press Enter on it: a click at the centre lands on the title, which renames the step.
- **Checking the UI:** screenshot through a throwaway Playwright spec (its own workspace) and delete it before committing. The app keeps its theme in `localStorage` (`oms-theme`), so set that to see dark mode; asking the browser for dark mode does nothing.
- **User guide:** `guide/` (Markdown, Material for MkDocs via `mkdocs.yml`), published to GitHub Pages by `.github/workflows/guide.yml` on pushes to `main`, with a Redoc API reference built from `api/openapi.yaml` at `api/`. Covers map users and workspace admins, not deployment. When the UI changes, update the affected page and rerun `make guide-shots` (needs `make up`; same `LD_LIBRARY_PATH` as e2e), which seeds a demo workspace on a fresh `oms_e2e` and rewrites `guide/images/` through `web/e2e/guide.spec.ts` (skipped in the normal e2e run). Build locally with `make guide MKDOCS="uvx --with-requirements guide-requirements.txt mkdocs"`. The server also embeds a copy at `/help/` (the **?** in the top bar), built without repo or edit links (`GUIDE_REPO_URL`/`GUIDE_EDIT_URI` empty) and served under its own looser CSP by `web/web.go`: the image's Dockerfile always builds it; locally run `make help` (same `MKDOCS`) before `make build`, or `/help/` says it isn't built. Keep the guide free of outside requests (the `privacy` plugin downloads fonts at build time; Redoc is inlined), so `/help/` works offline. The site is static, so GitLab Pages would only need a `pages` job running `make guide` with the output in `public/`.
- **Releases:** tag `vX.Y.Z` on `main` (see `docs/CHANGELOG.md`, which is the release record; no GitHub Release pages for now).
