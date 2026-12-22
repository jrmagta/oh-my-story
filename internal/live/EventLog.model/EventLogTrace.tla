--------------------------- MODULE EventLogTrace ---------------------------
(* Can the model do what the real code did? TestEventLogTraces writes TraceData:
   Tx, the ids each transaction committed, OtherMaps, those that changed another
   map, and Trace, what the test saw in order. Steps the test cannot see (commits, the hub, the server's end of the
   socket) are left to TLC to place. The trace fits when TLC reaches its end,
   which it reports as a violation of Unfinished. *)
EXTENDS EventLog, TraceData

VARIABLES i, asked  \* the next entry; a load or dial under way: "", "loading", "loaded", "dialling"

traceVars == <<vars, i, asked>>
TraceWriters == DOMAIN Tx
Begun(w) == \E k \in 1..(i - 1) : Trace[k].op = "begin" /\ Trace[k].w = w

TraceInit == Init /\ i = 1 /\ asked = ""

Unseen ==
  /\ i' = i
  /\ \/ /\ asked' = asked
        /\ \/ \E w \in Writers :
                \/ Begun(w) /\ Begin(w)
                \/ Insert(w) /\ mine'[w] \subseteq Tx[w]
                \/ mine[w] = Tx[w] /\ End(w, TRUE)
           \/ i = 1 /\ (ReadLogEnd \/ SetCursor)
           \/ ReadPage \/ Dispatch \/ SendBacklog \/ Forward \/ TooFarBehind
     \/ asked = "loading" /\ Load /\ asked' = "loaded"
     \/ asked = "dialling" /\ Open /\ asked' = ""

Seen ==
  /\ i <= Len(Trace) /\ i' = i + 1
  /\ LET e == Trace[i] IN
     CASE e.op = "begin"   -> UNCHANGED <<vars, asked>>
       [] e.op = "wrote"   -> pc[e.w] = "done" /\ UNCHANGED <<vars, asked>>
       [] e.op = "loading" -> asked' = "loading" /\ (IF loaded THEN Leave ELSE UNCHANGED vars)
       [] e.op = "loaded"  -> asked = "loaded" /\ cursor = e.n /\ asked' = "" /\ UNCHANGED vars
       [] e.op = "dial"    -> loaded /\ stream = "none" /\ cursor = e.n /\ asked' = "dialling" /\ UNCHANGED vars
       [] e.op = "receive" -> Receive /\ Head(wire) = e.n /\ cursor' = e.n /\ asked' = asked
       [] e.op = "close"   -> asked' = "" /\ (IF asked = "dialling" THEN UNCHANGED vars ELSE Disconnect)

TraceSpec == TraceInit /\ [][Unseen \/ Seen]_traceVars
Unfinished == i <= Len(Trace)
=============================================================================
