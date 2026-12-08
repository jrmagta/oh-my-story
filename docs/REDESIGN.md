# Redesign: the Oh My Story design system

Issue #84. The web app moves from the blink182-inspired look to the Oh My Story design system: <https://claude.ai/artifact/Xo1e2bWKsbaMtxB12mwtuS> (tokens, brand book, components, and an "Applying it to the app" guide this plan follows). It is a reskin and a layout tidy, not a feature change: behaviour, routes, test ids and accessible names stay as they are, so e2e passes untouched.

## End state

The app is paper-white and ink, with one warm colour, marigold, kept for the main action, the selection and the current release. Figtree for text and JetBrains Mono for keys and figures, both self-hosted. A light 52px top bar with the new logo replaces the black nav and the tricolour stripe. On the map, step cards are white with the step's colour on a pill behind the key; estimates are pills; status shows as a chip with a glyph; release lanes alternate two quiet greys instead of colour blocks. Settings pages are a single centred column. Both themes, `oms-light` and `oms-dark`, meet the design system's contrast rules.

## Decided with the user

| Question | Answer |
|---|---|
| Step card colour | No fill. The step's colour goes on a pill behind its key (reverses the M5-era fill) |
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
| 1 | **Foundations.** Tokens, `oms-light`/`oms-dark` themes, Figtree and JetBrains Mono, the theme-name migration, logo and favicon, the swatch palette and `textOn()`. Layout unchanged | main | e2e unchanged and green; screenshots of the map, a settings page and sign-in in both themes; a stored `blink-dark` opens dark |
| 2 | **Chrome.** Top bar (logo, breadcrumb, Map / Roadmap / History tabs, search, help, theme, avatar) replacing the black nav and stripe; buttons (outline, primary, quiet, danger); fields; menus and pickers; toasts; settings, members, labels, personas, workflows, webhooks, Jira and API token pages as one 720px column; sign-in, invite and reset; avatars | 1 | e2e green; screenshots of every changed screen in both themes; keyboard focus ring visible on each control; menus close with Escape and return focus |
| 3 | **Map.** Backbone cards, step cards (key pill, estimate pill, status chip, footer counts), release lanes and headers, dependency lines, selection and drag states, placeholders, zoom controls and minimap, the "13 of 26 points done" total | 2 | e2e green; map screenshots in both themes with coloured and plain cards, a selected card, a drag in progress and dependency lines shown |
| 4 | **Panels.** Details panel for steps and nodes (header, property list, sections), comments, attachments, history; roadmap | 3 | e2e green; panel and roadmap screenshots in both themes |
| 5 | **Guide and docs.** `make guide-shots`, guide wording checked against new labels, `PLAN.md`'s Design section rewritten to summarise the tokens and link the design system | 4 | `make guide` builds; `/help/` shows the new screenshots offline |

Each phase checks, before its PR: no raw hex outside `colours.ts` and the token block; text 4.5:1 on its ground in both themes, control borders and focus rings 3:1.
