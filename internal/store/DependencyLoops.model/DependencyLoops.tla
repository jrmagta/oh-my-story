-------------------------- MODULE DependencyLoops --------------------------
(* Dependencies between steps never form a loop, however changes overlap, and
   the changes never wait for each other in a circle (TLC's deadlock check):
   CreateDependency and DeleteDependency in internal/store/dependencies.go.

   Writers start over when they finish, so this covers any number of changes
   with up to Cardinality(Writers) in progress at once.

   Idealised:
   - One workspace. The lock is per workspace, and links never leave one.
   - A link may be made through any map. The app also asks for one of its steps
     to be on that map, which only rules changes out.
   - A step's own deletion is left out: its links stay, and the app's check
     still follows them, so restoring the step brings back nothing unchecked.
   - A change writes events for its own map and one other at most. The event
     log's lock, which serialises those inserts, is left out. *)
EXTENDS FiniteSets, TLC

CONSTANTS
  Steps, Maps, Writers,
  DepsLock,      \* CreateDependency takes the workspace's 'oms.deps.' lock
  EventsPass,    \* a map locked by its writer can still be given events by others
                 \* (FOR NO KEY UPDATE; FOR UPDATE would block the foreign key's lock)
  FreshReads     \* each query sees what has committed by then (READ COMMITTED);
                 \* otherwise a transaction keeps to its first query's snapshot

VARIABLES
  links,     \* committed <<blocker, blocked>> pairs
  pc, req,   \* each writer: where it is, and the change it is making
  snap,      \* what its transaction sees when FreshReads is FALSE
  mapLock, depsLock

vars == <<links, pc, req, snap, mapLock, depsLock>>

Nobody == "nobody"
None == [op |-> "none", map |-> "none", far |-> "none", blocker |-> "none", blocked |-> "none"]
Requests == [op : {"create", "delete"}, map : Maps, far : Maps, blocker : Steps, blocked : Steps]

RECURSIVE Grow(_, _)
Grow(S, L) == LET T == S \cup {l[2] : l \in {k \in L : k[1] \in S}} IN IF T = S THEN S ELSE Grow(T, L)
\* The steps that a step blocks, directly or through others.
Down(s, L) == Grow({l[2] : l \in {k \in L : k[1] = s}}, L)

Init ==
  /\ links = {}
  /\ pc = [w \in Writers |-> "idle"] /\ req = [w \in Writers |-> None]
  /\ snap = [w \in Writers |-> {}]
  /\ mapLock = [m \in Maps |-> Nobody] /\ depsLock = Nobody

Link(w) == <<req[w].blocker, req[w].blocked>>
Sees(w) == IF FreshReads THEN links ELSE snap[w]

\* The transaction ends: its locks go, and its links are everyone's.
Finish(w, L) ==
  /\ links' = L
  /\ pc' = [pc EXCEPT ![w] = "idle"] /\ req' = [req EXCEPT ![w] = None]
  /\ snap' = [snap EXCEPT ![w] = {}]
  /\ mapLock' = [m \in Maps |-> IF mapLock[m] = w THEN Nobody ELSE mapLock[m]]
  /\ depsLock' = IF depsLock = w THEN Nobody ELSE depsLock

\* A step cannot block itself, so such requests go no further.
Start(w, r) ==
  /\ pc[w] = "idle" /\ r.blocker # r.blocked
  /\ pc' = [pc EXCEPT ![w] = "lock map"] /\ req' = [req EXCEPT ![w] = r]
  /\ snap' = [snap EXCEPT ![w] = IF FreshReads THEN {} ELSE links]
  /\ UNCHANGED <<links, mapLock, depsLock>>

\* write: SELECT true FROM maps ... FOR UPDATE
LockMap(w) ==
  /\ pc[w] = "lock map" /\ mapLock[req[w].map] = Nobody
  /\ mapLock' = [mapLock EXCEPT ![req[w].map] = w]
  /\ pc' = [pc EXCEPT ![w] = IF req[w].op = "create" THEN "lock deps" ELSE "events"]
  /\ UNCHANGED <<links, req, snap, depsLock>>

\* CreateDependency: SELECT pg_advisory_xact_lock(hashtext('oms.deps.' || ...))
LockDeps(w) ==
  /\ pc[w] = "lock deps"
  /\ DepsLock => depsLock = Nobody
  /\ depsLock' = IF DepsLock THEN w ELSE depsLock
  /\ pc' = [pc EXCEPT ![w] = "check"]
  /\ UNCHANGED <<links, req, snap, mapLock>>

\* CreateDependency: WITH RECURSIVE down(id) ...
Check(w) ==
  /\ pc[w] = "check"
  /\ IF req[w].blocker \in Down(req[w].blocked, Sees(w))
     THEN Finish(w, links)
     ELSE pc' = [pc EXCEPT ![w] = "events"] /\ UNCHANGED <<links, req, snap, mapLock, depsLock>>

\* INSERT INTO or DELETE FROM dependencies, then appendEvents for both steps'
\* maps, then commit. A repeated link is refused by the unique constraint, which
\* changes nothing here. DeleteDependency has not taken the deps lock.
Commit(w) ==
  /\ pc[w] = "events"
  /\ EventsPass \/ mapLock[req[w].far] \in {Nobody, w}
  /\ Finish(w, IF req[w].op = "create" THEN links \cup {Link(w)} ELSE links \ {Link(w)})

Next == \E w \in Writers :
  \/ \E r \in Requests : Start(w, r)
  \/ LockMap(w) \/ LockDeps(w) \/ Check(w) \/ Commit(w)

Spec == Init /\ [][Next]_vars

\* Writers and maps are interchangeable, and so are steps.
Symmetry == Permutations(Writers) \cup Permutations(Maps) \cup Permutations(Steps)

---- (* What must hold *)

NoLoops == \A s \in Steps : s \notin Down(s, links)
=============================================================================
