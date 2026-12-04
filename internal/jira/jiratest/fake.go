// Package jiratest is a fake Jira Data Center for tests: enough of REST API v2
// to connect, behaving like Jira 10.3 with Jira Software and Advanced Roadmaps.
package jiratest

import (
	"encoding/json"
	"net/http"
	"strconv"
	"sync"
)

// Token is the personal access token the fake accepts unless told otherwise.
const Token = "fake-jira-pat"

// Fake is an http.Handler. Change its fields under Lock, or before serving.
type Fake struct {
	mu         sync.Mutex
	token      string
	version    string
	fields     []map[string]any
	issueTypes []string
	busy       int // reply 429 to this many more requests
	requests   []string
	auths      []string
}

// New returns a fake Jira 10.3.26 with the usual fields and issue types.
func New() *Fake {
	return &Fake{
		token:   Token,
		version: "10.3.26",
		fields: []map[string]any{
			field("summary", "Summary", false, ""),
			field("description", "Description", false, ""),
			field("customfield_10100", "Epic Link", true, "com.pyxis.greenhopper.jira:gh-epic-link"),
			field("customfield_10102", "Epic Name", true, "com.pyxis.greenhopper.jira:gh-epic-label"),
			field("customfield_10106", "Story Points", true, "com.atlassian.jira.plugin.system.customfieldtypes:float"),
			field("customfield_10200", "Parent Link", true, "com.atlassian.jpo:jpo-custom-field-parent"),
			field("customfield_10300", "Team", true, "com.atlassian.teams:rm-teams-custom-field-team"),
		},
		issueTypes: []string{"Initiative", "Epic", "Story", "Task", "Bug"},
	}
}

func field(id, name string, custom bool, kind string) map[string]any {
	f := map[string]any{"id": id, "name": name, "custom": custom, "schema": map[string]any{"type": "string"}}
	if kind != "" {
		f["schema"] = map[string]any{"type": "string", "custom": kind}
	}
	return f
}

// SetToken changes the token the fake accepts.
func (f *Fake) SetToken(t string) { f.mu.Lock(); f.token = t; f.mu.Unlock() }

// SetVersion changes the version serverInfo reports.
func (f *Fake) SetVersion(v string) { f.mu.Lock(); f.version = v; f.mu.Unlock() }

// RemoveField drops a field by name, as if its app weren't installed.
func (f *Fake) RemoveField(name string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i, fl := range f.fields {
		if fl["name"] == name {
			f.fields = append(f.fields[:i], f.fields[i+1:]...)
			return
		}
	}
}

// RemoveIssueType drops an issue type by name.
func (f *Fake) RemoveIssueType(name string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i, t := range f.issueTypes {
		if t == name {
			f.issueTypes = append(f.issueTypes[:i], f.issueTypes[i+1:]...)
			return
		}
	}
}

// Busy makes the next n requests get 429 with Retry-After: 1.
func (f *Fake) Busy(n int) { f.mu.Lock(); f.busy = n; f.mu.Unlock() }

// Requests lists "METHOD path" for every request so far.
func (f *Fake) Requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.requests...)
}

// Auths lists the Authorization header of every request so far.
func (f *Fake) Auths() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.auths...)
}

func (f *Fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, r.Method+" "+r.URL.Path)
	f.auths = append(f.auths, r.Header.Get("Authorization"))
	if f.busy > 0 {
		f.busy--
		w.Header().Set("Retry-After", "1")
		reply(w, http.StatusTooManyRequests, errors("Rate limit exceeded"))
		return
	}

	// Like Jira, serverInfo answers anyone.
	if r.Method == http.MethodGet && r.URL.Path == "/rest/api/2/serverInfo" {
		reply(w, http.StatusOK, map[string]any{
			"baseUrl": "http://" + r.Host, "version": f.version, "versionNumbers": []int{10, 3, 26},
			"deploymentType": "Server", "buildNumber": 10030026, "serverTitle": "Fake Jira",
		})
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+f.token {
		w.Header().Set("WWW-Authenticate", "OAuth realm=\"\"")
		reply(w, http.StatusUnauthorized, errors("You are not authenticated. Authentication required to perform this operation."))
		return
	}
	switch r.Method + " " + r.URL.Path {
	case "GET /rest/api/2/myself":
		reply(w, http.StatusOK, map[string]any{
			"name": "svc-oms", "key": "JIRAUSER10100", "displayName": "Oh My Story Sync", "emailAddress": "svc-oms@example.com", "active": true,
		})
	case "GET /rest/api/2/field":
		reply(w, http.StatusOK, f.fields)
	case "GET /rest/api/2/issuetype":
		out := make([]map[string]any, len(f.issueTypes))
		for i, t := range f.issueTypes {
			out[i] = map[string]any{"id": strconv.Itoa(10000 + i), "name": t, "subtask": false}
		}
		reply(w, http.StatusOK, out)
	default:
		reply(w, http.StatusNotFound, errors("No resource at "+r.URL.Path))
	}
}

func errors(msg string) map[string]any {
	return map[string]any{"errorMessages": []string{msg}, "errors": map[string]any{}}
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json;charset=UTF-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
