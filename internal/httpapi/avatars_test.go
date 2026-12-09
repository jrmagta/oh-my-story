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

func TestPersonaAvatar(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	b := buildMap(owner)
	viewer, _ := h.join(owner, "vera@example.com", "viewer")
	persona := str(owner.must(201, "POST", acme+"/personas", map[string]any{"name": "Shopper"}).body, "id")
	owner.must(200, "PATCH", b.path+"/nodes/"+b.obj, map[string]any{"personaIds": []string{persona}})
	path := acme + "/personas/" + persona + "/avatar"
	if a := owner.must(200, "GET", acme+"/personas", nil).list[0].(map[string]any)["avatar"]; a != nil {
		t.Fatalf("avatar before a choice = %v", a)
	}

	// An editor sets it; open maps get it as a persona update.
	conn := owner.mustDial(b.path, lastEventID(owner, b.path))
	chosen := map[string]any{"style": "notionists", "seed": "shopper-1"}
	if got := owner.must(200, "PUT", path, chosen).body; !reflect.DeepEqual(got["avatar"], chosen) || got["name"] != "Shopper" {
		t.Errorf("PUT answered %v", got)
	}
	ev := events(t, conn, 1)[0].Event
	if ev.Entity != "persona" || ev.Action != "update" || !reflect.DeepEqual(ev.After["avatar"], chosen) {
		t.Errorf("event = %+v", ev)
	}

	// It is on the persona everywhere it is read: the list, the map and a share link.
	if a := owner.must(200, "GET", acme+"/personas", nil).list[0].(map[string]any)["avatar"]; !reflect.DeepEqual(a, chosen) {
		t.Errorf("list avatar = %v", a)
	}
	personaIn := func(view map[string]any) any { return view["personas"].([]any)[0].(map[string]any)["avatar"] }
	if a := personaIn(owner.must(200, "GET", b.path, nil).body); !reflect.DeepEqual(a, chosen) {
		t.Errorf("map avatar = %v", a)
	}
	url := str(owner.must(201, "POST", b.path+"/share-links", map[string]any{}).body, "url")
	shared := h.client().must(200, "GET", "/api/shared/"+url[strings.LastIndex(url, "/s/")+3:], nil)
	if a := personaIn(shared.body["view"].(map[string]any)); !reflect.DeepEqual(a, chosen) {
		t.Errorf("shared avatar = %v", a)
	}

	// Viewers can't change it; bad shapes and other workspaces' ids are refused.
	viewer.must(403, "PUT", path, chosen)
	owner.must(400, "PUT", path, map[string]any{"style": "rings", "seed": ""})
	owner.must(404, "PUT", acme+"/personas/"+b.obj+"/avatar", chosen)

	// null goes back to the colour dot.
	if got := owner.must(200, "PUT", path, json.RawMessage("null")).body; got["avatar"] != nil {
		t.Errorf("after null = %v", got)
	}
}
