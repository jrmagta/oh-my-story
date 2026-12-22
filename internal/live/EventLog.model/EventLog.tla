------------------------------ MODULE EventLog ------------------------------
(* How a change reaches a browser: transactions append events to the log, one
   app instance's hub follows the log by "id > last", and a browser loads the
   map, streams from the last id it holds, and resumes after a disconnect.

   Idealised:
   - One browser, on one map, and one app instance. Instances share only the
     log. Writers in Elsewhere change other maps, which the browser never sees.
   - Writes to one map also queue for that map's row lock. That is left out, so
     here ids commit in order only because of LogLock.
   - The browser applies every event it receives. Its own reloads (for an event
     it cannot apply) are not modelled; a server's "resync" is.
   - The hub starting before the schema exists, and presence messages (which
     share the subscriber's buffer), are left out.
   - Buffer, page and backlog limits are small constants, not 256, 500, 1000. *)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Writers,      \* transactions that append events
  Elsewhere,    \* those of them that change another map
  PerTx,        \* most events in one transaction
  Buffer,       \* live.bufferSize
  Page,         \* live.batchSize
  MaxBacklog,   \* httpapi.maxBacklog
  LogLock,      \* writers take eventLogLock before their first insert
  DropOnStart   \* a hub that sets its first cursor drops those already watching

VARIABLES
  pc, mine,         \* each writer: "idle", "writing" or "done", and its ids
  lock,             \* who holds eventLogLock
  seq,              \* the id sequence; never rolled back
  committed,        \* ids readers can see
  hub, last, page,  \* the hub: "down", "read" or "up"; its cursor; events read, not handed out
  sub, chan,        \* its subscriber: "none", "open" or "dropped"; its buffer
  stream, sent,     \* the server's end of the socket, and the newest id it wrote
  wire,             \* messages on their way to the browser; Resync is one
  loaded, view, cursor  \* the browser: has a map; the events that map includes; lastEventId

writerVars == <<pc, mine, lock, seq, committed>>
hubVars    == <<hub, last, page>>
subVars    == <<sub, chan>>
streamVars == <<stream, sent, wire>>
pageVars   == <<loaded, view, cursor>>
vars == <<writerVars, hubVars, subVars, streamVars, pageVars>>

Nobody == "nobody"
Resync == 0
Max(S) == IF S = {} THEN 0 ELSE CHOOSE m \in S : \A x \in S : x <= m
Min(S) == CHOOSE m \in S : \A x \in S : m <= x
Above(n) == {i \in committed : i > n}
Here(S) == {i \in S : \A w \in Elsewhere : i \notin mine[w]}  \* events of the browser's map
First(n, S) == {i \in S : Cardinality({j \in S : j <= i}) <= n}
Ascending(S) == [k \in 1..Cardinality(S) |-> CHOOSE i \in S : Cardinality({j \in S : j <= i}) = k]

Init ==
  /\ pc = [w \in Writers |-> "idle"] /\ mine = [w \in Writers |-> {}]
  /\ lock = Nobody /\ seq = 0 /\ committed = {}
  /\ hub = "down" /\ last = 0 /\ page = {}
  /\ sub = "none" /\ chan = <<>>
  /\ stream = "none" /\ sent = 0 /\ wire = <<>>
  /\ loaded = FALSE /\ view = {} /\ cursor = 0

---- (* Writers: appendEvents in internal/store/write.go *)

\* SELECT pg_advisory_xact_lock($1)
Begin(w) ==
  /\ pc[w] = "idle"
  /\ LogLock => lock = Nobody
  /\ lock' = IF LogLock THEN w ELSE lock
  /\ pc' = [pc EXCEPT ![w] = "writing"]
  /\ UNCHANGED <<mine, seq, committed, hubVars, subVars, streamVars, pageVars>>

\* INSERT INTO events ... RETURNING id
Insert(w) ==
  /\ pc[w] = "writing" /\ Cardinality(mine[w]) < PerTx
  /\ seq' = seq + 1
  /\ mine' = [mine EXCEPT ![w] = @ \cup {seq + 1}]
  /\ UNCHANGED <<pc, lock, committed, hubVars, subVars, streamVars, pageVars>>

\* The transaction ends, which releases the lock.
End(w, commits) ==
  /\ pc[w] = "writing" /\ mine[w] # {}
  /\ pc' = [pc EXCEPT ![w] = "done"]
  /\ lock' = IF lock = w THEN Nobody ELSE lock
  /\ committed' = IF commits THEN committed \cup mine[w] ELSE committed
  /\ UNCHANGED <<mine, seq, hubVars, subVars, streamVars, pageVars>>

---- (* The hub: internal/live/hub.go *)

\* connect: h.store.LastEventID(ctx), when not started
ReadLogEnd ==
  /\ hub = "down"
  /\ hub' = "read" /\ last' = Max(committed)
  /\ UNCHANGED <<writerVars, page, subVars, streamVars, pageVars>>

\* connect: h.last, h.started = last, true
SetCursor ==
  /\ hub = "read"
  /\ hub' = "up"
  /\ sub' = IF DropOnStart /\ sub = "open" THEN "dropped" ELSE sub
  /\ UNCHANGED <<writerVars, last, page, chan, streamVars, pageVars>>

\* catchUp: h.store.EventsSince(ctx, after, batchSize)
ReadPage ==
  /\ hub = "up" /\ page = {} /\ Above(last) # {}
  /\ page' = First(Page, Above(last))
  /\ UNCHANGED <<writerVars, hub, last, subVars, streamVars, pageVars>>

\* catchUp: h.dispatch(&evs[i]); h.last = evs[i].ID. send drops a full subscriber.
Dispatch ==
  /\ page # {}
  /\ LET id == Min(page) IN
     /\ page' = page \ {id} /\ last' = id
     /\ IF sub # "open" \/ Here({id}) = {} THEN UNCHANGED subVars
        ELSE IF Len(chan) < Buffer THEN chan' = Append(chan, id) /\ sub' = sub
        ELSE sub' = "dropped" /\ chan' = chan
  /\ UNCHANGED <<writerVars, hub, streamVars, pageVars>>

---- (* The server's end of the socket: liveMap in internal/httpapi/live.go *)

\* s.hub.Subscribe, for a socket opened with ?after=cursor
Open ==
  /\ loaded /\ stream = "none"
  /\ stream' = "subscribed" /\ sent' = cursor /\ wire' = <<>>
  /\ sub' = "open" /\ chan' = <<>>
  /\ UNCHANGED <<writerVars, hubVars, pageVars>>

\* s.store.MapEventsSince(ctx, m.ID, mapID, after, maxBacklog+1), then write each
SendBacklog ==
  /\ stream = "subscribed"
  /\ LET backlog == Here(Above(sent)) IN
     IF Cardinality(backlog) > MaxBacklog
     THEN stream' = "closing" /\ wire' = Append(wire, Resync) /\ sent' = sent
     ELSE /\ stream' = "streaming"
          /\ wire' = wire \o Ascending(backlog)
          /\ sent' = IF backlog = {} THEN sent ELSE Max(backlog)
  /\ UNCHANGED <<writerVars, hubVars, subVars, pageVars>>

\* case msg, ok := <-sub.C(): if msg.Event.ID <= sent { continue }
Forward ==
  /\ stream = "streaming" /\ chan # <<>>
  /\ chan' = Tail(chan)
  /\ IF Head(chan) <= sent THEN UNCHANGED <<sent, wire>>
     ELSE sent' = Head(chan) /\ wire' = Append(wire, Head(chan))
  /\ UNCHANGED <<writerVars, hubVars, sub, stream, pageVars>>

\* if !ok { resync() }
TooFarBehind ==
  /\ stream = "streaming" /\ chan = <<>> /\ sub = "dropped"
  /\ stream' = "closing" /\ wire' = Append(wire, Resync)
  /\ UNCHANGED <<writerVars, hubVars, subVars, sent, pageVars>>

Hangup == sub' = "none" /\ chan' = <<>> /\ stream' = "none" /\ sent' = 0 /\ wire' = <<>>

---- (* The browser: web/src/map/live.ts, and MapView in internal/store/view.go *)

\* One snapshot, with lastEventId = max(id)
Load ==
  /\ ~loaded
  /\ loaded' = TRUE /\ view' = Here(committed) /\ cursor' = Max(committed)
  /\ UNCHANGED <<writerVars, hubVars, subVars, streamVars>>

\* applyEvents: if (ev.id <= v.lastEventId) continue
Receive ==
  /\ wire # <<>>
  /\ IF Head(wire) = Resync
     THEN Hangup /\ loaded' = FALSE /\ view' = {} /\ cursor' = 0
     ELSE /\ wire' = Tail(wire) /\ UNCHANGED <<subVars, stream, sent, loaded>>
          /\ IF Head(wire) <= cursor THEN UNCHANGED <<view, cursor>>
             ELSE view' = view \cup {Head(wire)} /\ cursor' = Head(wire)
  /\ UNCHANGED <<writerVars, hubVars>>

\* The person leaves the map, and may open it again.
Leave ==
  /\ loaded /\ stream = "none"
  /\ loaded' = FALSE /\ view' = {} /\ cursor' = 0
  /\ UNCHANGED <<writerVars, hubVars, subVars, streamVars>>

\* The connection breaks; anything on the wire is lost.
Disconnect ==
  /\ stream # "none" /\ Hangup
  /\ UNCHANGED <<writerVars, hubVars, pageVars>>

\* The app restarts; its hub starts over.
Restart ==
  /\ hub # "down" /\ Hangup
  /\ hub' = "down" /\ last' = 0 /\ page' = {}
  /\ UNCHANGED <<writerVars, pageVars>>

----
Next ==
  \/ \E w \in Writers : Begin(w) \/ Insert(w) \/ End(w, TRUE) \/ End(w, FALSE)
  \/ ReadLogEnd \/ SetCursor \/ ReadPage \/ Dispatch
  \/ Open \/ SendBacklog \/ Forward \/ TooFarBehind
  \/ Load \/ Receive \/ Leave \/ Disconnect \/ Restart

Spec == Init /\ [][Next]_vars

---- (* What must hold *)

\* A browser's map includes every change up to its lastEventId.
NoGaps == loaded => \A i \in Here(committed) : i <= cursor => i \in view

\* Events reach a browser once each, in order.
InOrder == \A k \in 1..Len(wire) :
  wire[k] # Resync => wire[k] > (IF k = 1 THEN cursor ELSE wire[k - 1])

\* When everything has been handed out and received, the browser is up to date.
Quiet ==
  /\ loaded /\ stream = "streaming" /\ sub = "open" /\ chan = <<>> /\ wire = <<>>
  /\ hub = "up" /\ page = {} /\ Above(last) = {}
UpToDate == Quiet => view = Here(committed)
=============================================================================
