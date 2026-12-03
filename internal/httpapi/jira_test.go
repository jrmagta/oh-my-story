package httpapi_test

import (
	"bytes"
	"context"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jrmagta/oh-my-story/internal/db"
	"github.com/jrmagta/oh-my-story/internal/jira/jiratest"
)

var (
	jiraKey      = bytes.Repeat([]byte{7}, 32)
	otherJiraKey = bytes.Repeat([]byte{9}, 32)
)

func TestJiraNeedsKey(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	if r := owner.must(200, "GET", acme+"/jira", nil); r.body["available"] != false || r.body["connection"] != nil {
		t.Errorf("GET = %s", r.raw)
	}
	r := owner.must(409, "PUT", acme+"/jira", map[string]any{"baseUrl": "https://jira.example.com", "token": "x"})
	if !strings.Contains(r.raw, "OMS_JIRA_ENCRYPTION_KEY") {
		t.Errorf("PUT = %s", r.raw)
	}
	owner.must(409, "POST", acme+"/jira/test", map[string]any{})
}

func TestJiraConnection(t *testing.T) {
	// Everything the server logs while this runs is kept, to check the token never shows.
	var logs bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	fake := jiratest.New()
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	h := newHarness(t, harnessOpts{jiraKey: jiraKey})
	owner := h.bootstrap()
	admin, _ := h.join(owner, "ad@example.com", "admin")
	editor, _ := h.join(owner, "ed@example.com", "editor")
	var raws []string
	keep := func(r resp) resp { raws = append(raws, r.raw); return r }

	if r := keep(owner.must(200, "GET", acme+"/jira", nil)); r.body["available"] != true || r.body["connection"] != nil {
		t.Errorf("before connecting: %s", r.raw)
	}

	// Only admins see or change it; API tokens act as editors at most.
	put := map[string]any{"baseUrl": srv.URL + "/", "token": jiratest.Token}
	editor.must(403, "GET", acme+"/jira", nil)
	editor.must(403, "PUT", acme+"/jira", put)
	write := str(owner.must(201, "POST", acme+"/api-tokens", map[string]any{"name": "w", "scope": "write"}).body, "token")
	h.tokenClient(write).must(403, "GET", acme+"/jira", nil)

	// Bad input is refused before anything is sent.
	owner.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL})
	owner.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": "http://jira.example.com", "token": "t"})
	owner.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "token": "two words"})
	owner.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "token": "t", "fieldOverrides": map[string]string{"epicName": "Epic Name"}})
	if n := len(fake.Requests()); n != 0 {
		t.Errorf("Jira was called %d times for refused input", n)
	}

	// Connecting tests at once: the server's version, the service account and the fields found.
	r := keep(admin.must(200, "PUT", acme+"/jira", put))
	c := r.body["connection"].(map[string]any)
	ch := c["lastCheck"].(map[string]any)
	if c["baseUrl"] != srv.URL || c["updatedByName"] != "ad@example.com" || ch["ok"] != true ||
		str(ch, "server", "version") != "10.3.26" || str(ch, "user", "displayName") != "Oh My Story Sync" ||
		str(ch, "fields", "epicName", "id") != "customfield_10102" || str(ch, "fields", "parentLink", "id") != "customfield_10200" ||
		len(ch["warnings"].([]any)) != 0 {
		t.Errorf("connected: %s", r.raw)
	}

	// Changing an override keeps the saved token, which still works.
	r = keep(owner.must(200, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "fieldOverrides": map[string]string{"storyPoints": "customfield_10300"}}))
	ch = r.body["connection"].(map[string]any)["lastCheck"].(map[string]any)
	if ch["ok"] != true || str(ch, "fields", "storyPoints", "name") != "Team" || ch["fields"].(map[string]any)["storyPoints"].(map[string]any)["overridden"] != true ||
		str(r.body, "connection", "fieldOverrides", "storyPoints") != "customfield_10300" {
		t.Errorf("override: %s", r.raw)
	}
	// Leaving fieldOverrides out keeps them too.
	r = keep(owner.must(200, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL}))
	if str(r.body, "connection", "fieldOverrides", "storyPoints") != "customfield_10300" {
		t.Errorf("kept overrides: %s", r.raw)
	}

	// A saved token never goes to another server.
	other := httptest.NewServer(jiratest.New())
	t.Cleanup(other.Close)
	r = owner.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": other.URL})
	if !strings.Contains(r.raw, "enter the token again") {
		t.Errorf("new URL without a token: %s", r.raw)
	}

	// Test connection reports a token Jira stopped accepting; the settings stay.
	fake.SetToken("rotated")
	r = keep(owner.must(200, "POST", acme+"/jira/test", map[string]any{}))
	ch = r.body["connection"].(map[string]any)["lastCheck"].(map[string]any)
	if ch["ok"] != false || !strings.Contains(str(ch, "error"), "Jira refused the token (401)") || str(r.body, "connection", "baseUrl") != srv.URL {
		t.Errorf("rotated: %s", r.raw)
	}
	// Saving a wrong token keeps it, with the failure, so it can be fixed.
	r = keep(owner.must(200, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "token": "still-wrong"}))
	if str(r.body, "connection", "lastCheck", "error") == "" {
		t.Errorf("wrong token: %s", r.raw)
	}
	fake.SetToken(jiratest.Token)
	keep(owner.must(200, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "token": " " + jiratest.Token + " "}))
	for i, a := range fake.Auths() {
		if a != "" && a != "Bearer "+jiratest.Token && a != "Bearer still-wrong" {
			t.Errorf("request %d sent %q", i, a)
		}
	}

	// The token is never sent back or logged, and the database holds it sealed.
	keep(owner.must(200, "GET", acme+"/jira", nil))
	for _, raw := range raws {
		if strings.Contains(raw, jiratest.Token) || strings.Contains(raw, "still-wrong") {
			t.Errorf("a reply shows the token: %s", raw)
		}
	}
	if strings.Contains(logs.String(), jiratest.Token) {
		t.Errorf("the log shows the token: %s", logs.String())
	}
	pool, err := db.Open(context.Background(), h.database)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var sealed []byte
	if err := pool.QueryRow(context.Background(), `SELECT token_sealed FROM jira_connections`).Scan(&sealed); err != nil ||
		bytes.Contains(sealed, []byte(jiratest.Token)) || len(sealed) < len(jiratest.Token)+28 {
		t.Errorf("sealed = %q, %v", sealed, err)
	}

	// Another workspace has its own (no) connection.
	owner.must(201, "POST", "/api/workspaces", map[string]string{"name": "Beta", "slug": "beta"})
	if r := owner.must(200, "GET", "/api/workspaces/beta/jira", nil); r.body["connection"] != nil {
		t.Errorf("beta: %s", r.raw)
	}
	owner.must(404, "POST", "/api/workspaces/beta/jira/test", map[string]any{})

	// A server with a different key can't open the token: it says so, and wants it again.
	h2 := newHarness(t, harnessOpts{database: h.database, jiraKey: otherJiraKey})
	owner2 := h2.client()
	owner2.must(200, "POST", "/api/auth/login", map[string]string{"email": "owner@example.com", "password": ownerPassword})
	r = owner2.must(200, "POST", acme+"/jira/test", map[string]any{})
	if ch := r.body["connection"].(map[string]any)["lastCheck"].(map[string]any); ch["ok"] != false || !strings.Contains(str(ch, "error"), "enter the token again") {
		t.Errorf("other key: %s", r.raw)
	}
	owner2.must(400, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL})
	owner2.must(200, "PUT", acme+"/jira", map[string]any{"baseUrl": srv.URL, "token": jiratest.Token})

	// Disconnecting forgets it.
	editor.must(403, "DELETE", acme+"/jira", nil)
	owner.must(204, "DELETE", acme+"/jira", nil)
	if r := owner.must(200, "GET", acme+"/jira", nil); r.body["connection"] != nil {
		t.Errorf("after disconnecting: %s", r.raw)
	}
	owner.must(404, "DELETE", acme+"/jira", nil)
	owner.must(404, "POST", acme+"/jira/test", map[string]any{})
}
