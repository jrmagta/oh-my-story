# Redesign: the Oh My Story design system

Issue #84. The web app moves from the blink182-inspired look to the Oh My Story design system: <https://claude.ai/artifact/Xo1e2bWKsbaMtxB12mwtuS> (tokens, brand book, components, and an "Applying it to the app" guide this plan follows). It is a reskin and a layout tidy, not a feature change: behaviour, routes, test ids and accessible names stay as they are, so e2e passes untouched.

## End state

The app is paper-white and ink, with one warm colour, marigold, kept for the main action, the selection and the current release. Figtree for text and JetBrains Mono for keys and figures, both self-hosted. A light 52px top bar with the new logo replaces the black nav and the tricolour stripe. On the map, step cards are white with the step's colour on a pill behind the key; estimates are pills; status shows as a chip with a glyph; release lanes alternate two quiet greys instead of colour blocks. Settings pages are a single centred column. Both themes, `oms-light` and `oms-dark`, meet the design system's contrast rules.

## Decided with the user

| Question | Answer |
|---|---|
| Card colour | No fill. Objective, activity and step cards show their colour as a 4px strip along the top edge; the card keeps its own ground and ink text (#93, replacing the earlier choice of a pill behind the step's key) |
| Sequencing | The redesign goes first; M6 resumes at phase 2 afterwards |
| Reference of record | `PLAN.md`'s Design section summarises the tokens and links the design system. Old mock-ups stay as history; no new mock-up |

## Defaults chosen (change any of these before the phase that uses them)

| Area | Choice | Why |
|---|---|---|
| Tokens | Every token goes in `app.css` as `--oms-<name>` under `[data-theme="oms-light"]` and `[data-theme="oms-dark"]`, exposed to Tailwind through `@theme inline`, replacing `--color-brand-*`, `--color-muted`, `--color-line`, `--color-card` and the rest. daisyUI's slots map onto the same values | One source of colour; components use classes or `var(--oms-…)`, never raw hex |
| Theme names | `oms-light` / `oms-dark`. A stored `blink-light` / `blink-dark` in `oms-theme` is mapped to the new name once | People's theme choice survives the upgrade |
| Fonts | `@fontsource-variable/figtree` and `@fontsource-variable/jetbrains-mono` | Self-hosted, so the app and `/help/` make no outside requests |
| Swatches | The eight `swatch-*` colours become the picker's palette; `textOn()` picks ink or white by best contrast. Stored colours from the old palette keep working | They are plain hex |
| Icons | Lucide via `lucide-react`, outline, 1.75 stroke | The design system's icon set |
| Guide | Screenshots rerun once, after the map and panels phases | Avoids redoing them per phase |

## Phases

| # | Phase | Input state | Proof |
|---|---|---|---|
| 1 ✅ | **Foundations.** Tokens, `oms-light`/`oms-dark` themes, Figtree and JetBrains Mono, the theme-name migration, logo and favicon, the swatch palette and `textOn()`. Layout unchanged | main | e2e unchanged and green; screenshots of the map, a settings page and sign-in in both themes; a stored `blink-dark` opens dark |
| 2 ✅ | **Chrome.** Top bar (logo, breadcrumb, Map / Roadmap / History tabs, search, help, theme, avatar) replacing the black nav and stripe; buttons (outline, primary, quiet, danger); fields; menus and pickers; toasts; settings, members, labels, personas, workflows, webhooks, Jira and API token pages as one 720px column; sign-in, invite and reset; avatars | 1 | e2e green; screenshots of every changed screen in both themes; keyboard focus ring visible on each control; menus close with Escape and return focus |
| 3 ✅ | **Map.** Backbone cards, step cards (key pill, estimate pill, status chip, footer counts), release lanes and headers, dependency lines, selection and drag states, placeholders, zoom controls and minimap, the "13 of 26 points done" total | 2 | e2e green; map screenshots in both themes with coloured and plain cards, a selected card, a drag in progress and dependency lines shown |
| 4 ✅ | **Panels.** Details panel for steps and nodes (header, property list, sections), comments, attachments, history; roadmap | 3 | e2e green; panel and roadmap screenshots in both themes |
| 5 ✅ | **Guide and docs.** `make guide-shots`, guide wording checked against new labels, `PLAN.md`'s Design section rewritten to summarise the tokens and link the design system | 4 | `make guide` builds; `/help/` shows the new screenshots offline |

Each phase checks, before its PR: no raw hex outside `colours.ts` and the token block; text 4.5:1 on its ground in both themes, control borders and focus rings 3:1.

Phase 1 notes:
- `web/src/app.css` holds every token as `--oms-<name>` (copied from the design system's `tokens.json`), with the light values also on `:root`. Tailwind sees the colours as `bg-surface`, `text-ink-muted`, `border-line`, `bg-status-done-soft` and so on, and the shadows as `shadow-card`, `shadow-lift` and `shadow-pop`. daisyUI's slots point at the same variables, so `oms-light` and `oms-dark` are defined once.
- The old names are gone rather than aliased: `--oms-muted`, `--oms-cell`, `--oms-card` and the rest were renamed at each use, and amber was sorted by meaning: the brand where it marked an action or selection, `status-progress` where it meant in progress, `focus` for focus outlines, and `brand-strong` where it was text.
- With no saved choice and no system preference, the app now opens light (it opened dark). A saved `blink-light` or `blink-dark` becomes `oms-light` or `oms-dark` on the next visit.
- The nav keeps its layout but sits on `surface` with a hairline, since the new logo's ink tiles need a light or dark ground that follows the theme; the tricolour stripe is gone. Phase 2 rebuilds the bar.
- Pages sit on `canvas` (daisyUI's root colour is set to it too), so the "new map", "new label" and similar boxes moved from `base-200` to `surface` to stand out from it.
- Body text is 14px at weight 400 (it was 15px at 600).
- `textOn()` picks ink (`#17181C`) or white by the better contrast, so some mid-tones now take ink where they took white (the old blue `#3B82C4`, the new green and teal).
- Workflow status colours are left as they are: the seeded ones are stored data, and the map colours status by category.

Phase 2 notes:
- The top bar is 52px: logo, the workspace's name, then its sections (Maps, Members, Workflows, Personas, Labels, Settings) as tabs. On a map the sections give way to the map's name and its views, **Map**, **Roadmap** and **History** (`role="group"` "View", as before); the workspace's name links back. The map page puts these in the bar through `InTopBar` (`pages/app.tsx`), a portal into slots the bar provides.
- **History** replaces **Activity** in the map's ⋯ menu. It is a toggle beside Map and Roadmap rather than a third layout, since the feed opens in a side panel over either; the panel is now titled History (`Map history`).
- Search looks like a field and also opens with `/` outside a text field (Ctrl+K and ⌘K still work).
- Buttons, fields and menus follow the design system through `.btn` (outline by default, `btn-primary`, `btn-ghost` for quiet, `btn-error` for danger), `.input`/`.select`, and `.menu-pop`/`.menu-item`; every popover uses the menu look. Menus and pickers close on Escape and put focus back on the button that opened them; the ⋯ menus move between items with the arrow keys.
- Toasts sit at the bottom centre; errors stay until dismissed with ✕.
- Avatars take a swatch from the person's id, with `textOn()` for the initials.
- Workspaces, Maps, Members, Workflows, Personas, Labels and Settings are one 720px column of `.box` sections under a `PageHead`; the old page band and its kicker are gone, since the top bar now says where you are. A list whose box would repeat the page's title (Maps, Labels, Personas) keeps its heading for screen readers only.
- Sign-in, setup, invite and reset: the lockup at 32px over a 400px box.
- Left for the map phase: the map header's tools, the filter bar, cards, bands and the zoom controls, which still use the old weights and uppercase. The map's name is already in `title-lg`.

Phase 3 notes:
- Step cards follow the design system's StepCard: the key and estimate along the top, the title (600, clamped at three lines; muted once done), labels as grey chips, then a footer with the status chip (just the glyph for To do and Done), file and comment counts, and the assignee's avatar. The pieces are `StatusChip`, `Estimate` and `Count` in `web/src/map/StepBits.tsx`.
- The dependency count (Waypoints icon and number, red while blocked) and the ⋯ menu share the card's top-right corner; the top row keeps room for them. The count still toggles that step's lines.
- A click on a step's title renames it (as since #88); the e2e specs that open the panel now click the card's top row.
- Selection is a 2px brand ring with the lift shadow. While dragging, the card in the overlay tilts 1.5° with the pop shadow and the cell under it turns brand-soft. The overlay's own box stays upright, because dnd-kit measures it to choose where the arrow keys go.
- Releases are lanes: a sunken header with a kicker (**Current release**, with a brand dot, for the first release with unfinished steps; **Release**; **Not planned** for Unscheduled, whose header is dashed), the name at 15px, the date, then "X of Y points done" (steps when nothing is estimated) and a 120px bar. Cells are transparent, alternate lanes faintly sunken; columns are 16px apart. The map's total sits in the header with the same bar.
- Placeholders (Add objective, Add activity, Add release, Add step) are 1px dashed in sentence case with a + icon.
- The map header and filter bar sit on the canvas without borders; Views, Filter and Lines are quiet buttons with icons, and the card size switch is a segmented control.
- The zoom controls are one floating group of small icon buttons; the minimap draws backbone cards in their colours and steps in grey.
- Dependency lines are 1.5px.
- The guide's screenshots were retaken (`make guide-shots`) and its map pages reworded for the new labels, ahead of phase 5's full pass.
- Left for phase 4: the roadmap's release headers and the details panel.

Phase 4 notes:
- The details panel (steps, objectives and activities) and the map's History panel are `panel-width` (480px) on `surface` with the pop shadow, sliding in over 180ms (not with reduced motion); the map, its header and the zoom controls keep that much room. The card's colour (a step's own, else its activity's) runs along the panel's top, as on the card.
- The header is no longer a block of status or card colour: the step's key and its status chip (or the eyebrow **Objective** / **Activity** and "in" its objective), the close button, then the title at 18px, still renamed in place.
- The panel keeps its **Details**, **Comments** and **History** tabs rather than the design system's single scrolling column, so links, counts and e2e stay as they are; the tabs take the design system's look (ink over a brand underline).
- Properties are a two-column list: muted labels in a 104px column, values left-aligned beside them. Sections (Description, Attachments, Dependencies, On maps) have eyebrow headings over a hairline, 24px in from the panel's edges.
- Comments have the author's avatar (32px; 24px on replies) beside the name, time and body; replies and the reply box line up with the text. Resolved is a done-coloured status chip.
- The roadmap keeps releases as columns (the design system sketches rows, but the roadmap is the map turned on its side, with the same cells and drag), and its headers follow ReleaseHeader: kicker (**Current release**, **Release** or **Not planned**), name, date, then points done with a bar. Late is a blocked chip beside the name, with the date in the blocked colour. `currentReleaseId` in `pages/map.tsx` picks the current release for both views.
- The last `icon-btn` (share dialog, saved views) and `.pill` uses are gone.

Phase 5 notes:
- The guide's screenshots were retaken in phases 3 and 4, as the map and panels changed; this phase checked the guide's wording against the app's labels once more (Add objective, Add activity).
- `PLAN.md`'s Design section now summarises the tokens and how the app uses them, and links the design system as the reference of record. The blink182 mock-ups in `docs/mockup/` stay as history.
- The guide itself (MkDocs Material) follows the design system too: the app's mark as its logo, Figtree and JetBrains Mono (downloaded at build time by the privacy plugin), canvas and surface colours from the tokens, a light top bar with a hairline, sentence-case headings, and no tricolour stripe.
- Proof: `make guide` and `make help` build in strict mode; `/help/` in the built app loads every page checked (home, The map, Steps, Roadmap) with all outside requests blocked, no failed requests, and the new screenshots.
