package jira_test

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jrmagta/oh-my-story/internal/jira"
	"github.com/jrmagta/oh-my-story/internal/jira/jiratest"
)

func TestParseKey(t *testing.T) {
	good := base64.StdEncoding.EncodeToString(make([]byte, 32))
	if k, err := jira.ParseKey(good + "\n"); err != nil || len(k) != 32 {
		t.Errorf("ParseKey(32 bytes) = %d, %v", len(k), err)
	}
	for _, bad := range []string{"", "short", base64.StdEncoding.EncodeToString(make([]byte, 16)), strings.Repeat("ab", 32)} {
		if _, err := jira.ParseKey(bad); err == nil {
			t.Errorf("ParseKey(%q) accepted", bad)
		}
	}
}

func TestSeal(t *testing.T) {
	key := make([]byte, 32)
	_, _ = rand.Read(key)
	s, err := jira.NewSealer(key)
	if err != nil {
		t.Fatal(err)
	}
	ws := []byte("workspace-1")
	a, b := s.Seal("secret-token", ws), s.Seal("secret-token", ws)
	if strings.Contains(string(a), "secret-token") || string(a) == string(b) {
		t.Error("sealed value shows the token or repeats")
	}
	if got, err := s.Open(a, ws); err != nil || got != "secret-token" {
		t.Errorf("Open = %q, %v", got, err)
	}
	// Another workspace, a changed byte, or another key can't open it.
	if _, err := s.Open(a, []byte("workspace-2")); !errors.Is(err, jira.ErrUnseal) {
		t.Errorf("other workspace: %v", err)
	}
	c := slices.Clone(a)
	c[len(c)-1] ^= 1
	if _, err := s.Open(c, ws); !errors.Is(err, jira.ErrUnseal) {
		t.Errorf("tampered: %v", err)
	}
	other := make([]byte, 32)
	_, _ = rand.Read(other)
	s2, _ := jira.NewSealer(other)
	if _, err := s2.Open(a, ws); !errors.Is(err, jira.ErrUnseal) {
		t.Errorf("other key: %v", err)
	}
	if _, err := s.Open([]byte("x"), ws); !errors.Is(err, jira.ErrUnseal) {
		t.Errorf("short: %v", err)
	}
}

func TestParseBaseURL(t *testing.T) {
	for in, want := range map[string]string{
		"https://jira.example.com":      "https://jira.example.com",
		" https://jira.example.com/ ":   "https://jira.example.com",
		"https://example.com/jira/":     "https://example.com/jira",
		"https://jira.example.com:8443": "https://jira.example.com:8443",
		"http://localhost:8090":         "http://localhost:8090",
		"http://127.0.0.1:8090/":        "http://127.0.0.1:8090",
		"http://[::1]:8090":             "http://[::1]:8090",
	} {
		if got, err := jira.ParseBaseURL(in); err != nil || got != want {
			t.Errorf("ParseBaseURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "jira.example.com", "ftp://jira.example.com", "http://jira.example.com", "https://u:p@jira.example.com",
		"https://jira.example.com/?a=1", "https://jira.example.com/#x", "https://"} {
		if _, err := jira.ParseBaseURL(bad); err == nil {
			t.Errorf("ParseBaseURL(%q) accepted", bad)
		}
	}
}

func serve(t *testing.T, h http.Handler) string {
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestCheck(t *testing.T) {
	ctx := context.Background()
	fake := jiratest.New()
	url := serve(t, fake)

	ch := jira.Test(ctx, jira.New(url, jiratest.Token, nil), jira.FieldIDs{})
	if !ch.OK || ch.Error != "" || ch.Server.Version != "10.3.26" || ch.User.DisplayName != "Oh My Story Sync" || ch.User.EmailAddress != "svc-oms@example.com" {
		t.Fatalf("check = %+v", ch)
	}
	f := ch.Fields
	if *f.EpicName != (jira.FieldRef{ID: "customfield_10102", Name: "Epic Name"}) ||
		*f.ParentLink != (jira.FieldRef{ID: "customfield_10200", Name: "Parent Link"}) ||
		*f.StoryPoints != (jira.FieldRef{ID: "customfield_10106", Name: "Story Points"}) {
		t.Errorf("fields = %+v %+v %+v", f.EpicName, f.ParentLink, f.StoryPoints)
	}
	if *ch.IssueTypes != (jira.IssueTypes{Initiative: true, Epic: true}) || len(ch.Warnings) != 0 {
		t.Errorf("types %+v, warnings %v", ch.IssueTypes, ch.Warnings)
	}
	for _, a := range fake.Auths() {
		if a != "" && a != "Bearer "+jiratest.Token {
			t.Errorf("Authorization: %q", a)
		}
	}

	// Overrides win, and one that isn't a field is warned about.
	ch = jira.Test(ctx, jira.New(url, jiratest.Token, nil), jira.FieldIDs{StoryPoints: "customfield_10300", ParentLink: "customfield_99999"})
	if *ch.Fields.StoryPoints != (jira.FieldRef{ID: "customfield_10300", Name: "Team", Overridden: true}) ||
		*ch.Fields.ParentLink != (jira.FieldRef{ID: "customfield_99999", Overridden: true}) ||
		!slices.Equal(ch.Warnings, []string{"Parent Link is set to customfield_99999, which isn't a field in this Jira"}) {
		t.Errorf("overrides: %+v %+v %v", ch.Fields.StoryPoints, ch.Fields.ParentLink, ch.Warnings)
	}

	// Without Advanced Roadmaps, Story Points or Initiatives, and on another version: still OK, with warnings.
	fake.RemoveField("Parent Link")
	fake.RemoveField("Story Points")
	fake.RemoveIssueType("Initiative")
	fake.SetVersion("9.12.0")
	ch = jira.Test(ctx, jira.New(url, jiratest.Token, nil), jira.FieldIDs{})
	want := []string{
		"Jira 9.12.0: the sync is built for Jira Data Center 10",
		"No Parent Link field: Advanced Roadmaps is needed to put Epics under Initiatives",
		"No Story Points field: estimates will stay on the map",
		"No Initiative issue type: activities are synced as Initiatives",
	}
	if !ch.OK || ch.Fields.ParentLink != nil || ch.IssueTypes.Initiative || !slices.Equal(ch.Warnings, want) {
		t.Errorf("missing pieces: %+v %v", ch, ch.Warnings)
	}

	// A wrong token fails at myself.
	ch = jira.Test(ctx, jira.New(url, "wrong", nil), jira.FieldIDs{})
	if ch.OK || !strings.Contains(ch.Error, "Jira refused the token (401)") || ch.Server != nil {
		t.Errorf("bad token: %+v", ch)
	}
}

func TestClientErrors(t *testing.T) {
	ctx := context.Background()
	cases := map[string]struct {
		h    http.HandlerFunc
		want string
	}{
		"redirect": {func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "https://jira.example.com/login.jsp", http.StatusFound)
		}, "Jira redirected to https://jira.example.com/login.jsp"},
		"html": {func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte("<html>sign in</html>"))
		}, "wasn't the JSON expected"},
		"captcha": {func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Seraph-LoginReason", "AUTHENTICATION_DENIED")
			w.WriteHeader(http.StatusForbidden)
		}, "CAPTCHA"},
		"error messages": {func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"errorMessages":["Field 'x' is wrong"],"errors":{}}`))
		}, "Jira replied 400 to /rest/api/2/serverInfo: Field 'x' is wrong"},
	}
	for name, c := range cases {
		_, err := jira.New(serve(t, c.h), "tok", nil).ServerInfo(ctx)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := jira.New("http://127.0.0.1:1", "tok", nil).ServerInfo(ctx); err == nil || !strings.HasPrefix(err.Error(), "couldn't reach Jira at http://127.0.0.1:1") {
		t.Errorf("unreachable: %v", err)
	}
}

func TestRateLimit(t *testing.T) {
	ctx := context.Background()
	fake := jiratest.New()
	url := serve(t, fake)
	shared := &jira.Limiter{}

	// Two clients of one connection share its limit: 10 requests take about 2 s at 5 a second.
	start := time.Now()
	done := make(chan struct{})
	for range 2 {
		go func() {
			c := jira.New(url, jiratest.Token, shared)
			for range 5 {
				if _, err := c.Myself(ctx); err != nil {
					t.Error(err)
				}
			}
			done <- struct{}{}
		}()
	}
	<-done
	<-done
	if d := time.Since(start); d < 1700*time.Millisecond {
		t.Errorf("10 requests took %v", d)
	}

	// 429s are retried after Retry-After, up to 3 times.
	fake.Busy(2)
	start = time.Now()
	if _, err := jira.New(url, jiratest.Token, nil).Myself(ctx); err != nil {
		t.Fatalf("after two 429s: %v", err)
	}
	if d := time.Since(start); d < 2*time.Second {
		t.Errorf("retries took %v; Retry-After is 1 s", d)
	}
	fake.Busy(4)
	if _, err := jira.New(url, jiratest.Token, nil).Myself(ctx); err == nil || !strings.Contains(err.Error(), "Jira is busy (429)") {
		t.Errorf("after four 429s: %v", err)
	}
}
