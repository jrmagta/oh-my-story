# Verification

Tests check examples. For the parts of Oh My Story where a rare ordering of events could lose someone's change, we also check a model of the design in every ordering, with [TLA+](https://lamport.azurewebsites.net/tla/tla.html). The approach comes from [PDD Kit](https://github.com/githubnext/pdd-kit) (#115). Neither the app nor CI depends on the kit: the checks need only Java and the TLA+ tools jar, which `make model` downloads and checks against a pinned SHA-256.

## Run it

`make model` needs Postgres (`make db-up`) and Java 11 or later, and takes about a minute. CI runs it in the `model` job. `make test` skips it.

## The event log

`internal/live/EventLog.model/EventLog.tla` models how a change reaches a browser:

1. A transaction appends events to the log while holding `eventLogLock` (`internal/store/write.go`).
2. The hub follows the log by id (`internal/live/hub.go`).
3. The server streams to the browser, starting with what it missed (`internal/httpapi/live.go`).
4. The browser loads, disconnects and resumes from its `lastEventId` (`web/src/map/live.ts`).

It checks three rules:

| Rule | Meaning |
|---|---|
| `NoGaps` | A browser's map includes every change up to its `lastEventId` |
| `InOrder` | Events reach a browser once each, in order |
| `UpToDate` | Once everything has been handed out and received, the browser has every change |

| Configuration | Expected result |
|---|---|
| `EventLog.cfg`: the app as written | All rules hold |
| `NoLogLock.cfg`: without `eventLogLock` | Breaks `NoGaps` |
| `NoDropOnStart.cfg`: a starting hub doesn't drop earlier watchers | Breaks `UpToDate`. This was a real bug, found by writing the model |

### Tied to the code

A model says nothing about the code unless the two agree. `TestEventLogTraces` runs the real server, Postgres and WebSocket with writers racing on two maps, records what a browser sees, and asks TLC whether the model could do the same (`EventLogTrace.tla`). It then removes one event from each recording and requires TLC to reject it.

### What it doesn't cover

- The rules are checked for three transactions of up to two events, one browser and one app instance, with small buffers. They are not proven for every size.
- The recordings cover loading, streaming, disconnecting and resuming. They don't cover a full buffer, a long backlog or a restart, which only the model covers. `TestWatchersFromBeforeTheHubReload` covers the late start.
- The test plays the browser. The TypeScript that applies events isn't run.
- The model assumes the browser applies every event it receives. When it can't, it reloads the map, and that reload isn't modelled. `web/e2e/step-live-reload.spec.ts` covers a reload that fails (#117).

## Changing the code

When you change how events are written, followed or streamed, change the model in the same PR. If `make model` fails:

- **`TestEventLogModel`:** the design has a flaw, or a rule changed. Run TLC by hand to see the steps that lead to it: `java -cp .cache/tla2tools-1.7.4.jar tlc2.TLC -config EventLog.cfg EventLog.tla` in the model's folder, with an absolute path to the jar.
- **`TestEventLogTraces`:** the code did something the model doesn't allow. Either the code is wrong or the model is out of date.

## Where else

- **Next candidate:** dependency cycles (`internal/store/dependencies.go`), where two people could each add a link that together make a loop.
- **Go and TypeScript proofs:** PDD Kit's provers for these (Gobra, LemmaScript) refused every existing file tried: `internal/rank`, `internal/role` and eight modules in `web/src/map`. They suit only small new functions written for them. Existing code isn't rewritten to suit them.
