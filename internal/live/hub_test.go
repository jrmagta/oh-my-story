package live_test

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jrmagta/oh-my-story/internal/db"
	"github.com/jrmagta/oh-my-story/internal/db/dbtest"
	"github.com/jrmagta/oh-my-story/internal/live"
	"github.com/jrmagta/oh-my-story/internal/store"
)

// On a first install the app can start before its schema exists (with
// CloudNativePG the migration Job runs after the app's pods are ready). The
// hub must not stop the server then, and must follow events once the
// migration lands.
func TestStartsBeforeTheSchema(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	url := dbtest.NewDatabase(t)
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	hub := live.New(pool)
	hub.Start(ctx) // no schema yet: must return, not fail

	if _, err := db.Migrate(ctx, url); err != nil {
		t.Fatal(err)
	}
	s := store.New(pool)
	u, err := s.Bootstrap(ctx, "owner@example.com", "Owner", "hash")
	if err != nil {
		t.Fatal(err)
	}
	ws, err := s.CreateWorkspace(ctx, u.ID, "Acme", "acme", "")
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.CreateMap(ctx, u.ID, ws.ID, store.MapInput{Name: "M"})
	if err != nil {
		t.Fatal(err)
	}
	sub := hub.Subscribe(ctx, ws.ID, m.ID, live.User{ID: u.ID, Name: "Owner"})
	defer hub.Unsubscribe(sub)
	n, err := s.CreateNode(ctx, u.ID, ws.ID, m.ID, store.NodeInput{Level: "objective", Title: "A"}, store.Position{})
	if err != nil {
		t.Fatal(err)
	}

	deadline := time.After(10 * time.Second)
	for {
		select {
		case msg := <-sub.C():
			if msg.Event != nil && msg.Event.EntityID == n.ID {
				return
			}
		case <-deadline:
			t.Fatal("no event for the node after the schema arrived")
		}
	}
}

// The hub can come up after browsers are already watching, when Postgres was
// out of reach as the server started. Events written before the hub found its
// place in the log are not handed out, so those watchers must be told to
// reload. (EventLog.model, NoDropOnStart.cfg, is this without the drop.)
func TestWatchersFromBeforeTheHubReload(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	url := dbtest.NewDatabase(t)
	if _, err := db.Migrate(ctx, url); err != nil {
		t.Fatal(err)
	}
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	s := store.New(pool)
	u, err := s.Bootstrap(ctx, "owner@example.com", "Owner", "hash")
	if err != nil {
		t.Fatal(err)
	}
	ws, err := s.CreateWorkspace(ctx, u.ID, "Acme", "acme", "")
	if err != nil {
		t.Fatal(err)
	}
	m, err := s.CreateMap(ctx, u.ID, ws.ID, store.MapInput{Name: "M"})
	if err != nil {
		t.Fatal(err)
	}

	// The hub's own pool cannot connect until reachable is set.
	var reachable atomic.Bool
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	cfg.BeforeConnect = func(context.Context, *pgx.ConnConfig) error {
		if !reachable.Load() {
			return errors.New("database out of reach")
		}
		return nil
	}
	hubPool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer hubPool.Close()
	hub := live.New(hubPool)
	hub.Start(ctx)
	sub := hub.Subscribe(ctx, ws.ID, m.ID, live.User{ID: u.ID, Name: "Owner"})
	defer hub.Unsubscribe(sub)

	if _, err := s.CreateNode(ctx, u.ID, ws.ID, m.ID, store.NodeInput{Level: "objective", Title: "Missed"}, store.Position{}); err != nil {
		t.Fatal(err)
	}
	reachable.Store(true)

	deadline := time.After(10 * time.Second)
	for {
		select {
		case msg, ok := <-sub.C():
			if !ok {
				return // dropped, so the browser reloads
			}
			if msg.Event != nil {
				t.Fatalf("got event %d with no word of the one before it", msg.Event.ID)
			}
		case <-deadline:
			t.Fatal("still watching, and never told about the missed event")
		}
	}
}
