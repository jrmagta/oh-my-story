package httpapi_test

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestMyAvatar(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	b := buildMap(owner)
	step := str(owner.must(201, "POST", b.path+"/steps", map[string]any{"title": "Email field", "activityId": b.act1}).body, "step", "id")
	owner.must(201, "POST", b.path+"/steps/"+step+"/comments", map[string]any{"bodyMd": "Looks good"})
	me := func() any { return owner.must(200, "GET", "/api/me", nil).body["user"].(map[string]any)["avatar"] }

	// Initials until a choice is made.
	if a := me(); a != nil {
		t.Fatalf("avatar before a choice = %v", a)
	}

	chosen := map[string]any{"style": "open-peeps", "seed": "Olive 7"}
	if got := owner.must(200, "PUT", "/api/me/avatar", chosen).body["avatar"]; !reflect.DeepEqual(got, chosen) {
		t.Errorf("PUT answered %v", got)
	}

	// It shows wherever the API names the person.
	if a := me(); !reflect.DeepEqual(a, chosen) {
		t.Errorf("/api/me avatar = %v", a)
	}
	members := owner.must(200, "GET", acme+"/members", nil).raw
	var ms []struct{ Avatar map[string]any }
	if err := json.Unmarshal([]byte(members), &ms); err != nil || len(ms) != 1 || !reflect.DeepEqual(ms[0].Avatar, chosen) {
		t.Errorf("members = %s", members)
	}
	comments := owner.must(200, "GET", b.path+"/steps/"+step+"/comments", nil).raw
	if !strings.Contains(comments, `"authorAvatar":{"style":"open-peeps","seed":"Olive 7"}`) {
		t.Errorf("comments = %s", comments)
	}
	login := h.client().must(200, "POST", "/api/auth/login", map[string]string{"email": "owner@example.com", "password": "owner-password-123"})
	if !reflect.DeepEqual(login.body["avatar"], chosen) {
		t.Errorf("login answered %v", login.body)
	}
	conn := owner.mustDial(b.path, lastEventID(owner, b.path))
	until(t, conn, "my avatar in presence", func(m liveMsg) bool {
		return m.Type == "presence" && len(m.Users) == 1 && reflect.DeepEqual(m.Users[0].Avatar, chosen)
	})

	// Back to initials.
	owner.must(200, "PUT", "/api/me/avatar", json.RawMessage("null"))
	if a := me(); a != nil {
		t.Errorf("avatar after null = %v", a)
	}

	for name, body := range map[string]any{
		"unknown style":   map[string]any{"style": "avataaars", "seed": "x"},
		"empty seed":      map[string]any{"style": "rings", "seed": ""},
		"long seed":       map[string]any{"style": "rings", "seed": strings.Repeat("x", 65)},
		"seed with a tab": map[string]any{"style": "rings", "seed": "a\tb"},
		"unknown field":   map[string]any{"style": "rings", "seed": "x", "colour": "red"},
	} {
		if r := owner.do("PUT", "/api/me/avatar", body); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.raw)
		}
	}
	if r := h.client().do("PUT", "/api/me/avatar", map[string]any{"style": "rings", "seed": "x"}); r.status != 401 {
		t.Errorf("signed out: %d", r.status)
	}
}
