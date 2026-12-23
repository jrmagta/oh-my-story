package httpapi_test

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket/wsjson"
	"github.com/jackc/pgx/v5"
)

const modelDir = "../live/EventLog.model"

// tlc model-checks spec with config in dir and returns the invariant it found
// broken, "Deadlock", or "" when it searched every state and found neither.
func tlc(t *testing.T, dir, spec, config string) string {
	t.Helper()
	jar := os.Getenv("TLA2TOOLS_JAR")
	if jar == "" {
		t.Skip("TLA2TOOLS_JAR is not set; run `make model`")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	// TLC unpacks its standard modules into java.io.tmpdir under fixed names, so
	// runs at the same time must not share one.
	cmd := exec.CommandContext(ctx, "java", "-XX:+UseParallelGC", "-Xmx1g", "-Djava.io.tmpdir="+t.TempDir(), "-cp", jar, "tlc2.TLC",
		"-workers", "2", "-metadir", t.TempDir(), "-config", config, spec)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if m := regexp.MustCompile(`Invariant (\w+) is violated`).FindSubmatch(out); m != nil {
		return string(m[1])
	}
	if strings.Contains(string(out), "Error: Deadlock reached.") {
		return "Deadlock"
	}
	if err != nil || !strings.Contains(string(out), "Model checking completed. No error has been found.") {
		t.Fatalf("TLC on %s with %s: %v\n%s", spec, config, err, out)
	}
	return ""
}

// The model of the event log holds, and stops holding without either of the
// two safeguards it is about.
func TestEventLogModel(t *testing.T) {
	for config, broken := range map[string]string{
		"EventLog.cfg":      "",
		"NoLogLock.cfg":     "NoGaps",
		"NoDropOnStart.cfg": "UpToDate",
	} {
		t.Run(config, func(t *testing.T) {
			t.Parallel()
			if got := tlc(t, modelDir, "EventLog.tla", config); got != broken {
				t.Errorf("broken invariant = %q, want %q", got, broken)
			}
		})
	}
}

// seen is one thing the test saw happen: a writer's request starting or
// returning (w), or what the browser did (n is an event id).
type seen struct {
	op, w string
	n     int64
}

type trace struct {
	mu      sync.Mutex
	entries []seen
}

func (tr *trace) add(op, w string, n int64) {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	tr.entries = append(tr.entries, seen{op, w, n})
}

// recorded is one run of the scenario: what was seen, in order, with event ids
// numbered from 1; the ids each writer committed; and the writers that changed
// a map the browser was not on.
type recorded struct {
	seen      []seen
	txs       map[string][]int64
	otherMaps []string
}

// The real log, hub and socket only do what the model allows: writers race on
// two maps while a browser on one of them loads, streams, disconnects, resumes
// and reloads.
func TestEventLogTraces(t *testing.T) {
	if os.Getenv("TLA2TOOLS_JAR") == "" {
		t.Skip("TLA2TOOLS_JAR is not set; run `make model`")
	}
	for seed := range uint64(8) {
		t.Run(fmt.Sprintf("seed %d", seed), func(t *testing.T) {
			t.Parallel()
			r := record(t, seed)
			if !fits(t, r) {
				t.Fatalf("the model cannot do this:\n%v\ntransactions %v, on other maps %v", r.seen, r.txs, r.otherMaps)
			}

			// A browser that missed an event must not fit, or the check proves nothing.
			for i := range r.seen[:len(r.seen)-1] {
				if r.seen[i].op == "receive" && r.seen[i+1].op == "receive" {
					missed := r.seen[i].n
					r.seen = slices.Delete(slices.Clone(r.seen), i, i+1)
					if fits(t, r) {
						t.Errorf("the model accepts a browser that missed event %d", missed)
					}
					return
				}
			}
			t.Error("the trace has no two events in a row to test with")
		})
	}
}

func record(t *testing.T, seed uint64) recorded {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	b, other := buildMap(owner), buildMap(owner)
	r := rand.New(rand.NewPCG(seed, 0))
	ctx := context.Background()
	db, err := pgx.Connect(ctx, h.database)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close(ctx)
	// Widen the gap between an event's insert and its commit, where ids could
	// commit out of order if the log's lock did not prevent it.
	if _, err := db.Exec(ctx, `
		CREATE FUNCTION slow_event() RETURNS trigger LANGUAGE plpgsql AS
			$$ BEGIN PERFORM pg_sleep(random() * 0.03); RETURN NULL; END $$;
		CREATE TRIGGER slow_event AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION slow_event()`); err != nil {
		t.Fatal(err)
	}

	var tr trace
	var mu sync.Mutex
	made := map[string]string{} // writer to the id of the row it created
	write := func(w string, on built, step bool) {
		tr.add("begin", w, 0)
		var id string
		if step { // two events
			id = str(owner.must(201, "POST", on.path+"/steps", map[string]any{"title": w, "activityId": on.act1}).body, "step", "id")
		} else { // one
			id = str(owner.must(201, "POST", on.path+"/nodes", map[string]any{"level": "objective", "title": w}).body, "id")
		}
		tr.add("wrote", w, 0)
		mu.Lock()
		made[w] = id
		mu.Unlock()
	}

	// load reads the map; done says it already has the last write.
	load := func() (cursor int64, done bool) {
		tr.add("loading", "", 0)
		view := owner.must(200, "GET", b.path, nil).body
		cursor = int64(view["lastEventId"].(float64))
		tr.add("loaded", "", cursor)
		return cursor, slices.Contains(titles(view, "nodes", "title"), "last")
	}
	base, done := load() // before any writer starts, so later ids are the trace's
	cursor := base

	var otherMaps []string
	var wg sync.WaitGroup
	for g := range 4 {
		on := b
		if g%2 == 1 {
			on = other
			otherMaps = append(otherMaps, fmt.Sprintf("w%d_0", g), fmt.Sprintf("w%d_1", g))
		}
		wg.Go(func() {
			for n := range 2 {
				write(fmt.Sprintf("w%d_%d", g, n), on, n == 0)
			}
		})
	}
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		wg.Wait()
		write("last", b, false)
	}()

	for !done {
		if r.IntN(3) == 0 {
			if cursor, done = load(); done {
				break
			}
		}
		tr.add("dial", "", cursor)
		conn := owner.mustDial(b.path, cursor)
		for n := 2 + r.IntN(4); n > 0 && !done; {
			rctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			var m liveMsg
			err := wsjson.Read(rctx, conn, &m)
			cancel()
			if err != nil {
				t.Fatalf("waiting for an event after %d: %v\nseen %v", cursor, err, tr.entries)
			}
			if m.Type == "event" {
				cursor = m.Event.ID
				tr.add("receive", "", cursor)
				done = m.Event.After["title"] == "last"
				n--
			} else if m.Type == "resync" {
				t.Fatal("told to reload, which this scenario never needs")
			}
		}
		tr.add("close", "", 0)
		conn.CloseNow()
	}
	<-finished

	// xmin is the transaction that wrote a row.
	rows, err := db.Query(ctx, `SELECT id, xmin::text, entity_id::text FROM events WHERE id > $1 ORDER BY id`, base)
	if err != nil {
		t.Fatal(err)
	}
	number := map[int64]int64{base: 0}
	byTx, txOf := map[string][]int64{}, map[string]string{}
	var id int64
	var tx, entity string
	if _, err := pgx.ForEachRow(rows, []any{&id, &tx, &entity}, func() error {
		number[id] = int64(len(number))
		byTx[tx] = append(byTx[tx], number[id])
		txOf[entity] = tx
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	txs := map[string][]int64{}
	for w, id := range made {
		txs[w] = byTx[txOf[id]]
	}
	for i, e := range tr.entries {
		if e.op == "loaded" || e.op == "dial" || e.op == "receive" {
			n, ok := number[e.n]
			if !ok {
				t.Fatalf("%s %d is not an event of the log", e.op, e.n)
			}
			tr.entries[i].n = n
		}
	}
	return recorded{tr.entries, txs, otherMaps}
}

// fits asks TLC whether the model has a behaviour that matches the run.
func fits(t *testing.T, r recorded) bool {
	t.Helper()
	dir := t.TempDir()
	for _, f := range []string{"EventLog.tla", "EventLogTrace.tla", "EventLogTrace.cfg"} {
		b, err := os.ReadFile(filepath.Join(modelDir, f))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, f), b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var tx, log []string
	for w, ids := range r.txs {
		tx = append(tx, fmt.Sprintf("%s |-> {%s}", w, strings.Trim(strings.ReplaceAll(fmt.Sprint(ids), " ", ", "), "[]")))
	}
	for _, e := range r.seen {
		log = append(log, fmt.Sprintf("[op |-> %q, w |-> %q, n |-> %d]", e.op, e.w, e.n))
	}
	data := fmt.Sprintf("---- MODULE TraceData ----\nEXTENDS Integers\nTx == [%s]\nOtherMaps == {\"%s\"}\nTrace == <<\n  %s\n>>\n====\n",
		strings.Join(tx, ", "), strings.Join(r.otherMaps, `", "`), strings.Join(log, ",\n  "))
	if err := os.WriteFile(filepath.Join(dir, "TraceData.tla"), []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	return tlc(t, dir, "EventLogTrace.tla", "EventLogTrace.cfg") == "Unfinished"
}
