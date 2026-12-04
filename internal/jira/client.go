// Package jira talks to Jira Data Center's REST API v2 with a personal access
// token. See docs/M6.md.
package jira

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// RequestsPerSecond is the most a connection sends, across a server.
	RequestsPerSecond = 5
	maxRetries        = 3
	maxRetryAfter     = 60 * time.Second
	maxResponse       = 16 << 20
)

// ParseBaseURL checks a Jira base URL and returns it without a trailing
// slash. It must be https, except on a loopback host (for tests). A context
// path such as /jira is kept.
func ParseBaseURL(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", errors.New("the Jira URL must be a full https:// address, such as https://jira.example.com")
	}
	if u.Scheme == "http" && !loopback(u.Hostname()) {
		return "", errors.New("the Jira URL must use https://, so the token isn't sent unencrypted")
	}
	u.Path = strings.TrimRight(u.Path, "/")
	u.RawPath = ""
	return u.String(), nil
}

func loopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// Limiter spaces a connection's requests and holds them all back after a 429.
type Limiter struct {
	mu   sync.Mutex
	next time.Time
}

// wait blocks until the next request may go.
func (l *Limiter) wait(ctx context.Context) error {
	l.mu.Lock()
	now := time.Now()
	at := l.next
	if at.Before(now) {
		at = now
	}
	l.next = at.Add(time.Second / RequestsPerSecond)
	l.mu.Unlock()
	if d := time.Until(at); d > 0 {
		t := time.NewTimer(d)
		defer t.Stop()
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-t.C:
		}
	}
	return nil
}

// pause holds every request back for d.
func (l *Limiter) pause(d time.Duration) {
	l.mu.Lock()
	if at := time.Now().Add(d); at.After(l.next) {
		l.next = at
	}
	l.mu.Unlock()
}

// Client is one connection's view of Jira.
type Client struct {
	base  string
	token string
	limit *Limiter
	http  *http.Client
}

// New returns a client. limit is shared by every client of one connection; nil gives this client its own.
func New(base, token string, limit *Limiter) *Client {
	if limit == nil {
		limit = &Limiter{}
	}
	return &Client{base: base, token: token, limit: limit, http: &http.Client{
		Timeout: 30 * time.Second,
		// A redirect means the URL is wrong; say where it points rather than follow it with the token.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// Error is a reply from Jira that isn't a success.
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Message }

// get fetches base+path into out, keeping to the rate limit and retrying on 429 and 503.
func (c *Client) get(ctx context.Context, path string, out any) error {
	for attempt := 0; ; attempt++ {
		if err := c.limit.wait(ctx); err != nil {
			return fmt.Errorf("gave up waiting to send to Jira: %w", err)
		}
		retry, err := c.try(ctx, path, out)
		if retry == 0 || attempt == maxRetries {
			return err
		}
		c.limit.pause(retry)
	}
}

// try makes one request. A non-zero duration asks for a retry after it.
func (c *Client) try(ctx context.Context, path string, out any) (time.Duration, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.base+path, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "oh-my-story")
	res, err := c.http.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err // the URL is ours; keep the reason
		}
		return 0, fmt.Errorf("couldn't reach Jira at %s: %v", c.base, err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxResponse))
	if err != nil {
		return 0, fmt.Errorf("reading Jira's reply: %v", err)
	}

	switch s := res.StatusCode; {
	case s == http.StatusTooManyRequests || s == http.StatusServiceUnavailable:
		return retryAfter(res.Header.Get("Retry-After")), &Error{s, fmt.Sprintf("Jira is busy (%d); try again shortly", s)}
	case s >= 300 && s < 400:
		return 0, &Error{s, fmt.Sprintf("Jira redirected to %s; use the address Jira is served at", res.Header.Get("Location"))}
	case s == http.StatusUnauthorized:
		return 0, &Error{s, "Jira refused the token (401): check it is a current personal access token"}
	case s == http.StatusForbidden && res.Header.Get("X-Seraph-LoginReason") == "AUTHENTICATION_DENIED":
		return 0, &Error{s, "Jira is asking this account for a CAPTCHA after failed sign-ins; sign in to Jira in a browser once to clear it"}
	case s >= 300:
		return 0, &Error{s, fmt.Sprintf("Jira replied %d to %s%s", s, path, jiraMessages(body))}
	}
	if err := json.Unmarshal(body, out); err != nil {
		return 0, fmt.Errorf("the reply from Jira to %s wasn't the JSON expected; is %s the Jira base URL?", path, c.base)
	}
	return 0, nil
}

// retryAfter reads Retry-After in seconds, defaulting to 5 and capped at a minute.
func retryAfter(h string) time.Duration {
	d := 5 * time.Second
	if n, err := strconv.Atoi(strings.TrimSpace(h)); err == nil && n >= 0 {
		d = time.Duration(n) * time.Second
	}
	return min(max(d, time.Second), maxRetryAfter)
}

// jiraMessages reads Jira's {"errorMessages": [...], "errors": {...}} body.
func jiraMessages(body []byte) string {
	var e struct {
		ErrorMessages []string          `json:"errorMessages"`
		Errors        map[string]string `json:"errors"`
	}
	if json.Unmarshal(body, &e) != nil {
		return ""
	}
	msgs := e.ErrorMessages
	for k, v := range e.Errors {
		msgs = append(msgs, k+": "+v)
	}
	if len(msgs) == 0 {
		return ""
	}
	m := strings.Join(msgs, "; ")
	if len(m) > 300 {
		m = m[:300] + "…"
	}
	return ": " + m
}

// ServerInfo is /rest/api/2/serverInfo.
type ServerInfo struct {
	Version        string `json:"version"`
	ServerTitle    string `json:"serverTitle"`
	DeploymentType string `json:"deploymentType"`
}

func (c *Client) ServerInfo(ctx context.Context) (ServerInfo, error) {
	var v ServerInfo
	return v, c.get(ctx, "/rest/api/2/serverInfo", &v)
}

// User is a Jira user, as /rest/api/2/myself gives it.
type User struct {
	Name         string `json:"name"`
	DisplayName  string `json:"displayName"`
	EmailAddress string `json:"emailAddress"`
}

func (c *Client) Myself(ctx context.Context) (User, error) {
	var v User
	return v, c.get(ctx, "/rest/api/2/myself", &v)
}

// Field is an entry of /rest/api/2/field.
type Field struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Custom bool   `json:"custom"`
	Schema struct {
		Type   string `json:"type"`
		Custom string `json:"custom"`
	} `json:"schema"`
}

func (c *Client) Fields(ctx context.Context) ([]Field, error) {
	var v []Field
	return v, c.get(ctx, "/rest/api/2/field", &v)
}

// IssueType is an entry of /rest/api/2/issuetype.
type IssueType struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Subtask bool   `json:"subtask"`
}

func (c *Client) IssueTypes(ctx context.Context) ([]IssueType, error) {
	var v []IssueType
	return v, c.get(ctx, "/rest/api/2/issuetype", &v)
}
