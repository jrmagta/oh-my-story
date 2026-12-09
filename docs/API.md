# oh-my-story — HTTP API

JSON over HTTP. The web app and the tests are the callers. Auth and workspaces arrived in M0; maps and workflows in M1 (see [Maps](#maps)).

## Conventions

- **Session:** cookie `oms_session`, `HttpOnly`, `SameSite=Lax`, `Secure` when `OMS_BASE_URL` is https. 30-day fixed lifetime. The server stores only the SHA-256 of the token. Signing in ends the session the browser held before and deletes the user's expired sessions.
- **CSRF:** every non-GET `/api` request must send `Content-Type: application/json`, or `application/octet-stream` for a file upload. If an `Origin` header is present it must equal `OMS_BASE_URL`, which the server normalises at startup to the form browsers send (lowercase, no default port). Browsers cannot send either cross-site without a CORS preflight, which the server never grants.
- **Errors:** `{"error": {"code": "<code>", "message": "<text>"}}`. Codes: `bad_request`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `gone`, `too_large` (413), `email_failed` (502).
- **Workspaces** are addressed by slug.

## Roles

Ordered `owner > admin > editor > commenter > viewer`. An action needs at least the role shown.

| Action | Minimum role |
|---|---|
| View workspace, list members | viewer |
| Comment (M2) | commenter |
| Edit maps and steps | editor |
| Invite, change roles, remove members, change settings, edit workflows and statuses | admin |
| Delete workspace | owner |

Extra rules:
- Only an owner can make someone an owner, or change or remove an owner.
- A workspace always keeps at least one owner. Demoting or removing the last owner, including leaving, returns `conflict`.
- Any member can leave a workspace (`DELETE` on their own membership).
- Invites cannot grant `owner`.

## Sign-up is invite-only

1. **Bootstrap:** while the `users` table is empty, `POST /api/setup` creates the first user. After that it returns `gone`.
2. **Invite:** an admin invites an email with a role. The email carries a link to `/invites/{token}` (7-day expiry, single use, one open invite per email per workspace).
3. **Accept:**
   - Signed in with the invited email: `POST /api/invites/{token}/accept` with `{}` adds the membership.
   - No account: the same call with `{displayName, password}` creates a local account, adds the membership and signs in. Holding the token proves control of the inbox.
   - Signed in with a different email: `forbidden`.
4. **SSO:** an OIDC login whose verified email matches an existing user links to that user. First and last name and email follow the provider: they are refreshed at every SSO sign-in. With no matching user, it creates one only if an open invite exists for that email; otherwise it is refused. The new user then accepts the invite as above. A deactivated user is refused even with an open invite.

## Endpoints

| Method and path | Auth | Body → response |
|---|---|---|
| `GET /api/setup` | none | → `{needsBootstrap}` |
| `POST /api/setup` | none | `{email, displayName, password}` → `201` user, sets session |
| `POST /api/auth/login` | none | `{email, password}` → user, sets session. Wrong email or password: `unauthenticated` (same message for both) |
| `POST /api/auth/logout` | session | → `204`, clears session |
| `GET /api/me` | session | → `{user, workspaces: [{slug, name, role}]}`. `user.avatar` is `{style, seed}` or null (initials) |
| `PUT /api/me/avatar` | session | `{style, seed}` or `null` → `{avatar}`. `style` is one of `notionists`, `notionists-neutral`, `open-peeps`, `pixel-art`, `shapes`, `rings`; `seed` is 1 to 64 characters on one line. The browser draws it with DiceBear. Members (`avatar`), comments (`authorAvatar`) and presence (`users[].avatar`) carry it |
| `POST /api/me/avatar/image` | session | the picture's bytes (`application/octet-stream`): PNG, JPEG or WebP up to 2 MB, sniffed; SVG, GIF and anything else `400`, larger `413` → `{avatar: {image}}`. Cropped to its centre square, turned upright from EXIF, scaled to 256 px and re-encoded (JPEG, or PNG with transparency) without metadata. The image it replaces is deleted, as is an uploaded image when a generated avatar or `null` is chosen |
| `GET /api/avatars/{id}` | session | the image, `Cache-Control: private, max-age=31536000, immutable` (a new upload has a new id). A person's picture for anyone signed in; a persona's for members of its workspace; otherwise `404` |
| `GET /api/shared/{token}/avatars/{id}` | none | a persona's picture through a share link to a map of its workspace; people's pictures are never shown on share links |
| `GET /api/auth/providers` | none | → `{oidc: {enabled, name}}` |
| `POST /api/auth/reset` | none | `{email}` → `204`, always (see Password reset) |
| `GET /api/auth/reset/{token}` | none | → `{email}`; used, replaced or expired: `gone` |
| `POST /api/auth/reset/{token}` | none | `{password}` → user; sets the password, ends all the user's sessions, signs this browser in. Used, replaced or expired: `gone` |
| `GET /auth/oidc/login?next=<path>` | none | browser redirect to the identity provider |
| `GET /auth/oidc/callback` | none | browser redirect to `next` (a local path, default `/`) with a session, or to `/login?error=<code>&next=<path>`: `not_invited`, `account_disabled`, `sso_email_unverified`, `sso_denied`, `sso_expired`, `sso_state`, `sso_failed` |
| `GET /api/workspaces` | session | → my workspaces |
| `POST /api/workspaces` | session | `{name, slug, keyPrefix?}` → `201` workspace; caller becomes owner. `keyPrefix` is the project key (CHC in CHC-12), unique on the server; left out, it is the first free suggestion for the name. `409` says whether the URL slug or the project key is taken |
| `GET /api/project-keys?name=&key=` | session | → `{suggestion, available?}`: the first free project key for the workspace name ("Cheshire Cat" gives CHC, then CHE, CHS, …), and whether `key` is free when given |
| `GET /api/workspaces/{slug}` | viewer | → workspace incl. `myRole` |
| `PATCH /api/workspaces/{slug}` | admin | `{name?, keyPrefix?, estimateUnit?}` → workspace. A project key another workspace has is `409`; existing steps keep their keys |
| `DELETE /api/workspaces/{slug}` | owner | → `204` |
| `GET /api/workspaces/{slug}/members` | viewer | → `[{userId, email, displayName, firstName, lastName, role}]`, by first name. `firstName` and `lastName` come from the identity provider and are null for accounts made with a password |
| `POST /api/workspaces/{slug}/members` | admin | `{directoryId, role}` → `201` member. Needs `OMS_OIDC_DIRECTORY`. Makes the person from the identity provider a member at once (no invite, no email): their account is made from the directory, or an existing one with their email is linked, and they sign in with SSO. `role` is not `owner`; `409` when they are a member already |
| `GET /api/workspaces/{slug}/directory?q=` | admin | → up to 20 `{id, email, firstName, lastName, name, member}`: enabled people with an email in the identity provider matching `q` (name, username or email, 1 to 100 characters). `id` is their provider user id |
| `PATCH /api/workspaces/{slug}/members/{userId}` | admin | `{role}` → member |
| `DELETE /api/workspaces/{slug}/members/{userId}` | admin, or self | → `204` |
| `DELETE /api/workspaces/{slug}/members/{userId}/avatar/image` | admin | → `204`; takes away the member's uploaded picture (back to initials) and deletes it. A generated avatar, or none, is left as it is |
| `GET /api/workspaces/{slug}/invites` | admin | → open invites |
| `POST /api/workspaces/{slug}/invites` | admin | `{email, role}` → `201` invite; sends the email. If sending fails: `email_failed`, and the invite is not kept |
| `DELETE /api/workspaces/{slug}/invites/{id}` | admin | → `204` |
| `GET /api/invites/{token}` | none | → `{workspaceName, email, role}`; expired or used: `gone` |
| `POST /api/invites/{token}/accept` | optional | `{}` or `{displayName, password}` → `{workspace}`, may set session |

Non-members get `not_found` for a workspace, so slugs do not leak.

Any other `/api/` path is a JSON `not_found`. Any other GET serves the web app (`index.html` for page routes, with a strict Content-Security-Policy and `Referrer-Policy: no-referrer`, since invite links carry their token in the path).

## Maps

All paths below start with `/api/workspaces/{slug}`. Reading needs viewer; map, node, release and step writes need editor; workflow and status writes need admin. Ids from another workspace, and malformed ids, return `not_found`. A rule the change breaks (a wrong parent level, an anchor that is not a sibling, a status from another workflow) returns `bad_request` with the reason.

Every write is logged in `events` in the same transaction (see `DATA_MODEL.md`). A write that changes nothing logs nothing.

**Positions.** Ordered things take `afterId` or `beforeId` (not both) to name the neighbour they go next to; with neither they go last. In a cell (an activity and release) the ids are step ids; elsewhere they are ids of the siblings themselves.

**Optional nulls.** Where noted, a field that is absent leaves the value alone and `null` clears it.

### Workflows and statuses

| Method and path | Body → response |
|---|---|
| `GET /workflows` | → `[{id, name, isDefault, statuses: [status]}]`, default first |
| `POST /workflows` | `{name}` → `201` workflow, with the standard four statuses |
| `PATCH /workflows/{id}` | `{name}` → workflow |
| `POST /workflows/{id}/statuses` | `{name, category, colour?, afterId?, beforeId?}` → `201` status. Duplicate name: `conflict` |
| `PATCH /statuses/{id}` | `{name?, category?, colour?}` → status |
| `POST /statuses/{id}/move` | `{afterId?, beforeId?}` → status |
| `DELETE /statuses/{id}?replacementId=<status>` | → `204`. Steps in the status move to the replacement, another status of the same workflow; required when any step uses it. A workflow keeps at least one status |

A status is `{id, workflowId, name, category, colour, rank}`; `category` is `todo`, `doing`, `done` or `blocked`.

### Labels

Labels belong to the workspace and are shared by its maps. A label is `{id, name}`.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /labels` | viewer | → `[label]`, by name |
| `POST /labels` | editor | `{name}` → `201` label. `name` 1 to 50 characters; `409` when the workspace has a label of that name, ignoring case |
| `PATCH /labels/{id}` | admin | `{name?}` → label. Same name rule |
| `DELETE /labels/{id}` | admin | → `204`. Takes the label off every step; the one `label` delete event says so, with no step events |

A step's labels are its `labelIds`, set with `PATCH .../steps/{id}`. Label events have no map, so every open map in the workspace gets them.

### Personas

Personas belong to the workspace and link to objectives. A persona is `{id, name, description, colour}`.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /personas` | viewer | → `[persona]`, by name |
| `POST /personas` | editor | `{name, description?, colour?}` → `201` persona. `name` 1 to 100 characters, `409` when taken ignoring case; `description` up to 2,000; `colour` defaults to `#8A8A93` |
| `PATCH /personas/{id}` | editor | `{name?, description?, colour?}` → persona |
| `POST /personas/{id}/avatar/image` | editor | a picture, as `POST /api/me/avatar/image` → persona. Deleting the persona or the workspace deletes it |
| `PUT /personas/{id}/avatar` | editor | `{style, seed}` or `null` → persona, as `PUT /api/me/avatar`. A persona's `avatar` is drawn in place of its colour dot; it is a `persona` update event and is on share links |
| `DELETE /personas/{id}` | editor | → `204`. Unlinks it from every objective, with one `persona` delete event |

An objective's personas are its `personaIds`, set with `PATCH .../nodes/{id}`; activities refuse them.

### Maps, nodes, releases, steps

| Method and path | Body → response |
|---|---|
| `GET /maps` | → `[map]` |
| `POST /maps` | `{name, description?, workflowId?}` → `201` map. The workflow defaults to the workspace default and cannot change later |
| `GET /maps/{mapId}` | → `{map, workflow, labels, personas, nodes, releases, steps, placements, dependencies, otherSteps, lastEventId}`: the whole map, deleted items left out. `dependencies` are the links touching steps on this map; `otherSteps` names their ends on other maps; `elsewhere` lists `{stepId, mapId, mapName}` for steps on this map that are on other maps too. `lastEventId` is the newest event included, for resuming the live feed |
| `PATCH /maps/{mapId}` | `{name?, description?}` → map |
| `DELETE /maps/{mapId}` | → `204` (soft delete) |
| `POST /maps/{mapId}/nodes` | `{level, title, parentId?, description?, colour?, afterId?, beforeId?}` → `201` node. `level` is `objective` (no parent) or `activity` (`parentId` an objective) |
| `PATCH /maps/{mapId}/nodes/{id}` | `{title?, description?, colour?, personaIds?}` → node. `colour`: `#RRGGBB`; null clears it, giving the level's default look. `personaIds` replaces an objective's personas: personas of this workspace, no repeats, at most 20; `bad_request` on an activity |
| `POST /maps/{mapId}/nodes/{id}/move` | `{parentId, afterId?, beforeId?}` → node. `parentId` is required: an objective for an activity, `null` for an objective; a node keeps its level |
| `DELETE /maps/{mapId}/nodes/{id}` | → `204`. Deletes the node, the activities under it and their steps |
| `POST /maps/{mapId}/nodes/{id}/restore` | `{}` → node. Restores what that delete removed; the parent must not be deleted |
| `POST /maps/{mapId}/releases` | `{name, description?, targetDate?, afterId?, beforeId?}` → `201` release |
| `PATCH /maps/{mapId}/releases/{id}` | `{name?, description?, targetDate?}` → release. `targetDate`: optional null |
| `POST /maps/{mapId}/releases/{id}/move` | `{afterId?, beforeId?}` → release |
| `DELETE /maps/{mapId}/releases/{id}` | → `204`. Its steps go to the end of their activity's Unscheduled cell |
| `POST /maps/{mapId}/steps` | `{title, activityId, releaseId?, descriptionMd?, afterId?, beforeId?}` → `201 {step, placement}`. Gets the next workspace key (`PREFIX-n`) and the workflow's first status |
| `PATCH /maps/{mapId}/steps/{id}` | `{title?, descriptionMd?, statusId?, assigneeId?, estimate?, colour?, labelIds?}` → step. `assigneeId`: optional null; must be a member. `estimate`: 0 to 9999.99 with at most two decimals, in the workspace's `estimateUnit`; null clears it. `colour`: `#RRGGBB`, or null to take the activity's colour. `labelIds` replaces the step's labels: labels of this workspace, no repeats, at most 20 |
| `POST /maps/{mapId}/steps/{id}/move` | `{activityId, releaseId, version, afterId?, beforeId?}` → `{placement, stale}`. `releaseId` is required, `null` for Unscheduled. `version` is the step version the client showed; the move applies regardless and `stale` says whether someone changed the step since |
| `DELETE /maps/{mapId}/steps/{id}` | → `204` (soft delete) |
| `POST /maps/{mapId}/steps/{id}/restore` | `{}` → step. Its activity must not be deleted |
| `POST /maps/{mapId}/placements` | `{stepId, activityId, releaseId?, afterId?, beforeId?}` → `201 {step, placement}`. Shows an existing step of the workspace on this map too. The map must use the workflow of the step's status (`bad_request` otherwise); `conflict` when it is on this map already |
| `DELETE /maps/{mapId}/steps/{id}/placement` | → placement (where it was, for undo). Takes the step off this map; `bad_request` when this is its only map (delete it instead) |
| `POST /maps/{mapId}/dependencies` | `{blockerId, blockedId}` → `201` dependency. Both are live steps of this workspace, at least one on this map. `bad_request` for a step blocking itself or a link that would make a loop; `conflict` when the link exists |
| `DELETE /maps/{mapId}/dependencies/{id}` | → `204`. The link must touch a step on this map |

Shapes: map `{id, workflowId, name, description}`; node `{id, parentId, level, title, description, colour, personaIds, rank, version, attachmentCount}`; release `{id, name, description, targetDate, rank}` with `targetDate` as `YYYY-MM-DD`; step `{id, key, title, descriptionMd, statusId, assigneeId, estimate, colour, labelIds, commentCount, attachmentCount, version}` with `estimate` a number or null, `colour` null when the step takes its activity's colour, and `labelIds` sorted; placement `{id, stepId, activityId, releaseId, rank}`; dependency `{id, blockerId, blockedId}`; other step `{id, key, title, done, mapId, mapName}`.

A step on several maps is one step: one key, one status, one history. A change to it (edit, delete, restore, comments, being put on or taken off a map) is an event on every map it is on; the copies for maps other than the one written through are echoes, which a step's own history leaves out. Deleting an activity keeps steps that are also on another map: they are hidden on this map until the activity is restored. Deleting a step deletes it from every map.

A dependency change is an event on every map either step is on. When a step's status changes, maps that link to it without showing it get a `stepref` `update` event with `{done, key}`. Share links leave out links to steps on other maps.

Limits: names 1 to 100 characters, titles 1 to 500, descriptions up to 50,000; colours are `#RRGGBB`.

### Comments

Steps, objectives and activities take comments. A comment is `{id, stepId, nodeId, parentId, authorId, authorName, bodyMd, mentionIds, resolved, edited, deleted, createdAt, attachments}`: one of `stepId` and `nodeId` is set, and `attachments` are its files (empty once deleted). A thread is a first comment (`parentId` null) and its replies, one level deep. Comments are map events (entity `comment`, carrying `stepId` or `nodeId`), so open maps get them live; steps and nodes carry `commentCount`, their own comments only (an activity's does not include its steps'). Webhook consumers: a `comment.*` event for an objective or activity has `nodeId` set and `stepId` null.

The endpoints below under `/steps/{id}/` also exist under `/nodes/{id}/` for an objective or activity, with the same roles and rules; a mention email then links to the card's details.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /maps/{mapId}/steps/{id}/comments` | viewer | → `[comment]`, oldest first. A deleted comment is listed, blanked, only while it has replies |
| `POST /maps/{mapId}/steps/{id}/draft-attachments?name=…` | commenter | a file's bytes, as for a step's file → `201` attachment with `stepId` and `commentId` null: a draft for a comment being written. Only its uploader can download it, and it makes no event. Drafts not claimed within a day are deleted |
| `POST /maps/{mapId}/steps/{id}/comments` | commenter | `{bodyMd, parentId?, mentionIds?, attachmentIds?}` → `201` comment. `attachmentIds` (up to 20) are your drafts on this step, which become the comment's files (`400` for anything else). `bodyMd` 1 to 10,000 characters; `parentId` a live first comment of the same step; `mentionIds` workspace members (up to 50). Each member newly mentioned, other than the author, gets one email with a link to the step |
| `PATCH /maps/{mapId}/comments/{id}` | commenter | `{bodyMd?, mentionIds?, resolved?, attachmentIds?}` → comment. Body, mentions and files: the author only (`403` otherwise). `attachmentIds` is every file the comment keeps: its files left out are deleted, and your drafts listed are added. `resolved`: a first comment only, by its author or an editor |
| `DELETE /maps/{mapId}/comments/{id}` | commenter | → `204`. The author, or an admin |

### Attachments

A file is `{id, stepId, nodeId, commentId, name, contentType, size, uploadedBy, uploaderName, createdAt}`: a step's (`stepId` set), an objective's or activity's (`nodeId` set), a comment's (`commentId` set; see Comments) or a draft (none set). The bytes are stored in Postgres and sent only by the download endpoint. `contentType` is worked out from the bytes, never taken from the uploader. Files are map events (entity `attachment`, carrying `stepId` or `nodeId`, `name`, `contentType` and `size`); a step's are echoed to every map the step is on. Steps and nodes carry `attachmentCount`. A file is reached only through its step, node or comment, so it is hidden while that is deleted and comes back with it. A comment's files make no events of their own: they travel in the comment's. Every 15 minutes each server removes, for good, drafts more than a day old and files deleted (or on comments deleted) more than 30 days ago; sweepers on several servers skip each other's rows.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /maps/{mapId}/steps/{id}/attachments` | viewer | → `[attachment]`, oldest first |
| `GET /maps/{mapId}/nodes/{id}/attachments` | viewer | → an objective's or activity's `[attachment]`, oldest first |
| `POST /maps/{mapId}/nodes/{id}/attachments?name=…` | editor | as for a step → `201` attachment |
| `POST /maps/{mapId}/steps/{id}/attachments?name=…` | editor | the file's bytes, `Content-Type: application/octet-stream` → `201` attachment. `name` up to 255 characters; any path before it is dropped. `413` above `OMS_ATTACHMENT_MAX_MB` |
| `DELETE /maps/{mapId}/attachments/{id}` | editor | → `204`. The file's step must be on this map |
| `POST /maps/{mapId}/attachments/{id}/restore` | editor | → `204` |
| `GET /api/workspaces/{slug}/attachments/{id}` | viewer | → the bytes. PNG, JPEG, GIF and WebP are sent `inline`, everything else (SVG and HTML included) as an `attachment` download; every response has `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`. The ETag is the SHA-256; files never change, so they are cached privately for a year and `If-None-Match` gets `304` |

Markdown (descriptions, comments) refers to a file as `attachment:<id>`: `![name](attachment:<id>)` shows an image inline and `[name](attachment:<id>)` links to a file. The app turns the id into the download URL, the workspace's or a share link's, so the text never holds a workspace slug or token. Other clients reading descriptions should do the same.

### Links

Steps, objectives and activities take links (#75). A link is `{id, stepId, nodeId, url, title, addedBy, adderName, createdAt}`: one of `stepId` and `nodeId` is set. `url` is a full `http://` or `https://` address of at most 2048 characters (other schemes, such as `javascript:`, are refused with `400`); `title` is optional, at most 200 characters, and kept on one line. Links are map events (entity `link`, carrying `stepId` or `nodeId`, `url` and `title`; webhooks `link.create`, `link.delete`, `link.restore`); a step's are echoed to every map the step is on. Steps and nodes carry `linkCount`. Like files, a link is hidden while its step or node is deleted and comes back with it.

| Endpoint | Role | |
|---|---|---|
| `GET /maps/{mapId}/steps/{id}/links` | viewer | → `[link]`, oldest first |
| `GET /maps/{mapId}/nodes/{id}/links` | viewer | → an objective's or activity's `[link]` |
| `POST /maps/{mapId}/steps/{id}/links` | editor | `{url, title?}` → `201` link |
| `POST /maps/{mapId}/nodes/{id}/links` | editor | as for a step |
| `DELETE /maps/{mapId}/links/{id}` | editor | → `204`. The link's step or node must be on this map |
| `POST /maps/{mapId}/links/{id}/restore` | editor | → `204` |

From a script: `curl --data-binary @spec.pdf -H 'Content-Type: application/octet-stream' -H 'Authorization: Bearer oms_…' '…/maps/{mapId}/steps/{id}/attachments?name=spec.pdf'`. A process handles at most four uploads or downloads at once; more wait their turn.

### API tokens

Admins make tokens for scripts and other tools. A token is sent as `Authorization: Bearer oms_…` and works on this workspace's `/api/workspaces/{slug}/…` endpoints only: as a viewer (`read`) or an editor (`write`). It cannot use account endpoints (`/api/me`, `/api/workspaces`), which answer `403`, or other workspaces (`404`). Requests with a token need no Origin check, since browsers never send one on their own; a bad, revoked or expired token answers `401` and is never replaced by the session cookie. Each token acts as its own bot user, so history names it ("CI bot (token)") and the event log records `actor_kind` `token`.

| Method and path | Body → response |
|---|---|
| `GET /api-tokens` | → `[token]`, not revoked, newest first. Admins |
| `POST /api-tokens` | `{name, scope, expiresInDays?}` → `201` token with `token`, shown only here. `scope`: `read` or `write`; `expiresInDays`: 30, 90, 365 or null (never). Admins |
| `DELETE /api-tokens/{id}` | → `204`. Revokes it. Admins |

Shape: token `{id, name, scope, prefix, creatorName, expiresAt, lastUsedAt, createdAt}`. Only a hash of the token is stored; `prefix` is its first characters, to tell tokens apart.

### Webhooks

Admins send the workspace's changes to other systems. A webhook is `{id, url, events, active, createdAt}`; `events` lists `entity.action` types (such as `step.update`, `comment.create`) or `"*"` for all.

| Method and path | Body → response |
|---|---|
| `GET /webhooks` | → `[webhook]`. Admins |
| `POST /webhooks` | `{url, events}` → `201` webhook with `secret`, shown only here. `url` is http(s), at most 2,000 characters |
| `PATCH /webhooks/{id}` | `{url?, events?, active?}` → webhook. `active: false` pauses it: changes made meanwhile are not sent later |
| `DELETE /webhooks/{id}` | → `204` |
| `GET /webhooks/{id}/deliveries` | → the latest 50 deliveries, newest first: `{id, type, status, attempts, lastStatusCode, lastError, nextAttemptAt, createdAt, deliveredAt}`; `status` is `pending`, `sent` or `failed` |
| `POST /webhooks/{id}/test` | `{}` → `201` delivery of type `ping` |

Each change a webhook asks for is queued in the same transaction as its event, so none is lost or doubled. Echoes (a linked step's copies for its other maps) and `stepref` notes are not sent. A delivery is a `POST` of JSON `{id, type, workspace: {id, slug, name}, map: {id, name} | null, actor: {id, name, kind} | null, event}`, with headers `X-OMS-Event` (the type), `X-OMS-Delivery` (the id) and `X-OMS-Signature: sha256=<hex>`, the HMAC-SHA256 of the body with the webhook's secret. A `2xx` answer within 15 seconds counts as sent; anything else, redirects included, is retried after 1 minute, 5, 30, 2 hours and 12 hours, then marked `failed`. Each server instance sends; they claim due deliveries with `FOR UPDATE SKIP LOCKED` and a two-minute lease, so each is sent once (a sender that stops mid-send leaves it to be retried). Finished deliveries are kept 30 days.

Addresses are checked when a webhook is saved and again when connecting, after DNS: link-local addresses (including the cloud metadata address `169.254.169.254`) and `fd00:ec2::254` are always refused; `OMS_WEBHOOK_BLOCK_PRIVATE=true` also refuses loopback and private ranges. Proxies from the environment are not used, since they would connect on the server's behalf.

### Jira

Admins connect the workspace to Jira Data Center (M6, `docs/M6.md`). The server needs `OMS_JIRA_ENCRYPTION_KEY` to keep the token; without it `PUT` and `POST …/test` answer `409`. The token is sealed with AES-256-GCM, bound to the workspace, and never sent back or logged. API tokens can't use these endpoints.

| Endpoint | Notes |
|---|---|
| `GET /jira` | → `{available, connection}`: `available` says whether the server has the key; `connection` is null, or `{baseUrl, fieldOverrides, lastCheck, updatedByName, updatedAt}` |
| `PUT /jira` | `{baseUrl, token?, fieldOverrides?}` → the same, after testing the connection. A failed test is saved with its error. `baseUrl` is https (http only on a loopback host) and may have a context path. Leave `token` out to keep the saved one, except when `baseUrl` changes: a saved token only goes to the server it was given for. `fieldOverrides` is `{epicName, parentLink, storyPoints}`, each a `customfield_NNNNN` id or `""` for the one found; left out, the saved overrides stay |
| `POST /jira/test` | `{}` → the same, after testing the saved connection again |
| `DELETE /jira` | → `204`. Forgets the connection and token |

`lastCheck` is `{checkedAt, ok, error, server, user, fields, issueTypes, warnings}`. A test reads `/rest/api/2/serverInfo`, `/myself`, `/field` and `/issuetype`. `ok` means Jira accepted the token; `server` is `{version, serverTitle, deploymentType}`, `user` the token's account. `fields` gives each role's field, `{id, name, overridden}` or null: Epic Name and Parent Link are found by their plugin types, Story Points by name. `issueTypes` is `{initiative, epic}`. `warnings` lists what later sync features need and this Jira lacks. Requests to Jira keep to 5 a second per workspace in each server; a `429` or `503` waits for `Retry-After` (at most a minute) and is retried up to 3 times. Redirects are not followed.

### Share links

A share link shows a map read-only to anyone who has it, without an account. Its token is returned once, in the `url` when the link is made, and only its hash is stored. A link is `{id, creatorName, expiresAt, lastUsedAt, createdAt}`.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /maps/{mapId}/share-links` | editor | → `[link]`, newest first; revoked links are left out, expired ones are listed |
| `POST /maps/{mapId}/share-links` | editor | `{expiresInDays?}` (7, 30, 90, or null for never) → `201` link with `url` |
| `DELETE /maps/{mapId}/share-links/{id}` | editor | → `204`. Revokes it |
| `GET /api/shared/{token}` | none | → `{workspaceName, estimateUnit, view}`, `view` being the map payload with every step's `assigneeId` null and `commentCount` 0. `404` when the link is unknown, revoked or expired, or its map deleted. Records when the link was last used; sends `X-Robots-Tag: noindex` |
| `GET /api/shared/{token}/steps/{id}/attachments` | none | → `[attachment]` of a step on the link's map, with `uploadedBy` null and `uploaderName` empty. `404` for a step not on that map |
| `GET /api/shared/{token}/nodes/{id}/attachments` | none | → the same for an objective or activity of the link's map |
| `GET /api/shared/{token}/steps/{id}/links` | none | → `[link]` of a step on the link's map, with `addedBy` null and `adderName` empty |
| `GET /api/shared/{token}/nodes/{id}/links` | none | → the same for an objective or activity of the link's map |
| `GET /api/shared/{token}/attachments/{id}` | none | → the bytes of a file of a live step on the link's map, with the workspace download's headers; any other file is `404`. Does not count as a use of the link |

### Search

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /search?q=` | viewer | → up to 20 `{stepId, key, title, statusId, mapId, mapName, activityId, activity}`. A step whose key is `q` (ignoring case) comes first; then steps where every word of `q` starts a word of the title or description, best match first, ties by key. Deleted steps and steps on deleted maps are left out. `q` up to 200 characters; with no letters or digits the list is empty |

### Saved views

A saved view is a named map filter: `{id, name, filter, shared, createdBy, creatorName}`. `filter` is `{labels, statuses, assignees, personas, releases, text, mode}` (the first five are id lists, `none` meaning Unassigned or Unscheduled; `mode` is `highlight` or `hide`), the same shape the map's filter bar uses. A view is private to its creator until shared. Views are not map content, so they are not in the event log or the live feed.

| Endpoint | Role | Body → response |
|---|---|---|
| `GET /maps/{mapId}/views` | viewer | → `[view]`: the map's shared views and the caller's own, by name |
| `POST /maps/{mapId}/views` | viewer | `{name, filter, shared?}` → `201` view. `shared: true` needs editor. The filter is checked for shape (no other fields, at most 100 values per list, text up to 200) |
| `PATCH /maps/{mapId}/views/{id}` | viewer | `{name?, filter?, shared?}` → view. Only the creator; anyone else gets `not_found`. Sharing needs editor |
| `DELETE /maps/{mapId}/views/{id}` | viewer | → `204`. The creator, or an admin for a shared view |

### History

| Method and path | Response |
|---|---|
| `GET /maps/{mapId}/history?before=&limit=` | the map's events, newest first |
| `GET /maps/{mapId}/steps/{id}/history?before=&limit=` | the step's events, its placement moves, its links, its files and its comments, newest first; kept after the step is deleted |
| `GET /maps/{mapId}/nodes/{id}/history?before=&limit=` | an objective's or activity's own events, its files and its comments, newest first. Its steps' changes are in their own history |

Both need viewer and return `{entries: [event + actorName], next}`. `actorName` is `""` when the account no longer exists. `limit` is 1 to 200 (default 50); pass `next` as `before` for the following page; `next` is null on the last one.

### Live

`GET /maps/{mapId}/live?after=<lastEventId>` (viewer) upgrades to a WebSocket. `after` is the `lastEventId` of the map payload the client holds. The server sends JSON messages and never reads any:

| Message | Meaning |
|---|---|
| `{type: "event", event}` | One event after `after`, oldest first: first the backlog, then live ones. Ids only grow and none repeat |
| `{type: "presence", users: [{id, name}]}` | Everyone watching the map now, on any instance, each once, sorted by name. Sent whenever it changes. `users` is left out when nobody is on the map |
| `{type: "resync"}` | The client is too far behind (over 1,000 events, or too slow to read): reload the map and reconnect from its new `lastEventId`. The socket then closes |

An event is `{id, mapId, actorId, entity, entityId, action, before, after, at}`. `entity` is `map`, `node`, `release`, `step`, `placement`, `workflow` or `status`; `action` is `create`, `update`, `move`, `delete` or `restore`. A create carries the whole entity in `after`; an update or move carries the changed fields in `before` and `after`, plus the new `version` where the entity has one; a placement move also carries the step's new version as `stepVersion`. A delete carries the fields that name the row in `before` (a node's `title` and `level`, a step's `key` and `title`, a release's, status's or map's `name`), a restore the same in `after`; a restore brings back rows the client no longer holds, so clients reload on it. Workspace-wide events (workflows and statuses, `mapId` null) go to every map in the workspace.

The upgrade needs the session cookie and an `Origin` equal to `OMS_BASE_URL`'s host (or none, for non-browser clients). The server pings every 25 seconds and closes the socket within a minute of the caller leaving the workspace.

## OpenAPI

`api/openapi.yaml` describes every `/api` endpoint as OpenAPI 3.1, written by hand. The server sends it at `GET /api/openapi.yaml` (no sign-in), and the web app shows it in Swagger UI at `/docs/api`, where "Try it out" calls this server with your session or an API token (Authorize). Settings → API tokens links to both. Swagger UI comes from `swagger-ui-dist`, the self-contained bundle with its own React (the `swagger-ui` module build renders with `ReactDOM.render`, which React 19 removed), loaded only on that page; its `@scarf/scarf` install analytics are switched off in `web/package.json`. `TestOpenAPICoversRoutes` fails when the server has a route the file does not describe, or the reverse, and `TestOpenAPISchemasMatchStructs` when a schema's fields differ from the Go struct it describes; CI lints the file with Redocly (`redocly.yaml` lists the rules it leaves off, and why). The file keeps one layout, which that test reads: paths two spaces in under `paths:`, their methods four spaces in. When an endpoint changes, change the file and this document together.

## Validation

- Email: trimmed, must contain one `@`; stored case-insensitively.
- Password: 12 to 256 characters. Hashed with argon2id (m=19 MiB, t=2, p=1), PHC string format.
- Display name: 1 to 100 characters after trimming.
- Slug: `^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`.
- Key prefix: `^[A-Z][A-Z0-9]{0,9}$`.

## Configuration added in phase 3

| Variable | Default | Use |
|---|---|---|
| `OMS_BASE_URL` | `http://localhost:8080` | links in emails, Origin check, Secure cookie |
| `OMS_SMTP_ADDR` | empty: emails are logged, not sent | `host:port` |
| `OMS_SMTP_USERNAME`, `OMS_SMTP_PASSWORD` | empty | PLAIN auth when set |
| `OMS_MAIL_FROM` | `oh-my-story <no-reply@localhost>` | sender |
| `OMS_OIDC_ISSUER` | empty: SSO off | issuer URL as it appears in tokens |
| `OMS_OIDC_DISCOVERY_URL` | the issuer | where the server fetches discovery (differs in compose) |
| `OMS_OIDC_CLIENT_ID`, `OMS_OIDC_CLIENT_SECRET` | — | required when the issuer is set |
| `OMS_OIDC_NAME` | `SSO` | button label |
| `OMS_OIDC_DIRECTORY` | empty | `keycloak`: admins add people from the realm in Members (see `docs/SSO.md`) |
| `OMS_WEBHOOK_BLOCK_PRIVATE` | empty (off) | `true` stops webhooks posting to loopback and private addresses |
| `OMS_ATTACHMENT_MAX_MB` | `10` | largest file an upload may carry, 1 to 1024 |
| `OMS_BANNER_TEXT` | empty: no bars | one line, up to 200 characters, in a red bar at the top and bottom of every page (the app and `/help/`); the server writes it into the pages it serves |
| `OMS_JIRA_ENCRYPTION_KEY` | empty: Jira can't be connected | 32 random bytes in base64 (`openssl rand -base64 32`) that seal Jira tokens. With another key, saved tokens must be entered again |

## Password reset

- Only active accounts with a password get an email; accounts that sign in only through SSO do not, so a reset cannot add a password that bypasses SSO.
- `POST /api/auth/reset` answers `204` for any well-formed address. The lookup and the email happen after the reply, so neither the answer nor its timing says whether an account exists.
- The email links to `/reset/{token}`. A token works once, for one hour. A new request replaces the account's earlier unused tokens, and at most one email per account goes out per minute.

## Deferred

Login rate limiting, email change, session listing and revoke-all.
