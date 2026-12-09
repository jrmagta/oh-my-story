package httpapi_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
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

// photo is a w × h opaque PNG, as someone's picture might be.
func photo(t *testing.T, w, h int) []byte {
	t.Helper()
	m := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			m.Set(x, y, color.RGBA{uint8(x), uint8(y), 128, 255})
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// postImage uploads data to an avatar image endpoint.
func (c *client) postImage(want int, path string, data []byte) map[string]any {
	c.h.t.Helper()
	r := c.send("POST", path, "application/octet-stream", data, nil)
	if r.status != want {
		c.h.t.Fatalf("POST %s: %d, want %d: %s", path, r.status, want, r.body)
	}
	if want != 200 {
		return nil
	}
	return decode(c.h.t, r.body)
}

func TestAvatarImages(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	b := buildMap(owner)
	admin, _ := h.join(owner, "ada@example.com", "admin")
	editor, editorID := h.join(owner, "ed@example.com", "editor")
	viewer, _ := h.join(owner, "vi@example.com", "viewer")
	// Otto was a member, so he has an account, but has left.
	outsider, ottoID := h.join(owner, "otto@example.com", "viewer")
	owner.must(204, "DELETE", acme+"/members/"+ottoID, nil)

	// A person uploads a picture: it comes back as a 256 px JPEG with an image id.
	mine := editor.postImage(200, "/api/me/avatar/image", photo(t, 600, 400))["avatar"].(map[string]any)
	first, _ := mine["image"].(string)
	if first == "" || len(mine) != 1 {
		t.Fatalf("avatar = %v", mine)
	}
	got := viewer.send("GET", "/api/avatars/"+first, "", nil, nil)
	if got.status != 200 || got.header.Get("Content-Type") != "image/jpeg" ||
		!strings.Contains(got.header.Get("Cache-Control"), "immutable") || got.header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("GET image: %d %v", got.status, got.header)
	}
	if cfg, format, err := image.DecodeConfig(bytes.NewReader(got.body)); err != nil || format != "jpeg" || cfg.Width != 256 || cfg.Height != 256 {
		t.Errorf("image: %s %dx%d %v", format, cfg.Width, cfg.Height, err)
	}
	members := owner.must(200, "GET", acme+"/members", nil).raw
	if !strings.Contains(members, `"avatar":{"image":"`+first+`"}`) {
		t.Errorf("members = %s", members)
	}

	// Another upload replaces it, and the old image is gone.
	second := editor.postImage(200, "/api/me/avatar/image", photo(t, 300, 300))["avatar"].(map[string]any)["image"].(string)
	if second == first {
		t.Fatal("the new upload reused the image id")
	}
	if r := viewer.send("GET", "/api/avatars/"+first, "", nil, nil); r.status != 404 {
		t.Errorf("replaced image: %d", r.status)
	}

	// Refused: other types, broken images, over 2 MB, a JSON body; an image id can't be chosen.
	editor.postImage(400, "/api/me/avatar/image", []byte("GIF89a\x01\x00\x01\x00"))
	editor.postImage(400, "/api/me/avatar/image", []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`))
	editor.postImage(400, "/api/me/avatar/image", append([]byte("\x89PNG\r\n\x1a\n"), "broken"...))
	editor.postImage(413, "/api/me/avatar/image", bytes.Repeat([]byte{0}, 2<<20+1))
	if r := editor.send("POST", "/api/me/avatar/image", "application/json", []byte("{}"), nil); r.status != 400 {
		t.Errorf("JSON body: %d", r.status)
	}
	if r := editor.do("PUT", "/api/me/avatar", map[string]any{"image": second}); r.status != 400 {
		t.Errorf("choosing an image id: %d %s", r.status, r.raw)
	}

	// Choosing a generated avatar deletes the uploaded one.
	editor.must(200, "PUT", "/api/me/avatar", map[string]any{"style": "rings", "seed": "x"})
	if r := viewer.send("GET", "/api/avatars/"+second, "", nil, nil); r.status != 404 {
		t.Errorf("image after choosing a style: %d", r.status)
	}

	// An admin clears a member's uploaded picture; a generated avatar is left alone.
	third := editor.postImage(200, "/api/me/avatar/image", photo(t, 50, 80))["avatar"].(map[string]any)["image"].(string)
	clear := acme + "/members/" + editorID + "/avatar/image"
	editor.must(403, "DELETE", clear, nil)
	admin.must(204, "DELETE", clear, nil)
	if a := editor.must(200, "GET", "/api/me", nil).body["user"].(map[string]any)["avatar"]; a != nil {
		t.Errorf("avatar after an admin cleared it = %v", a)
	}
	if r := viewer.send("GET", "/api/avatars/"+third, "", nil, nil); r.status != 404 {
		t.Errorf("cleared image: %d", r.status)
	}
	editor.must(200, "PUT", "/api/me/avatar", map[string]any{"style": "rings", "seed": "kept"})
	admin.must(204, "DELETE", clear, nil)
	if a := editor.must(200, "GET", "/api/me", nil).body["user"].(map[string]any)["avatar"]; a == nil {
		t.Error("clearing the image took away a generated avatar")
	}

	// A persona's picture: editors upload it; members and the map's share links can see it.
	persona := str(owner.must(201, "POST", acme+"/personas", map[string]any{"name": "Shopper"}).body, "id")
	personaPath := acme + "/personas/" + persona + "/avatar/image"
	viewer.postImage(403, personaPath, photo(t, 40, 40))
	p := editor.postImage(200, personaPath, photo(t, 40, 40))
	img := p["avatar"].(map[string]any)["image"].(string)
	if p["name"] != "Shopper" {
		t.Errorf("persona = %v", p)
	}
	if r := viewer.send("GET", "/api/avatars/"+img, "", nil, nil); r.status != 200 {
		t.Errorf("member fetches persona image: %d", r.status)
	}
	url := str(owner.must(201, "POST", b.path+"/share-links", map[string]any{}).body, "url")
	token := url[strings.LastIndex(url, "/s/")+3:]
	anon := h.client()
	if r := anon.send("GET", "/api/shared/"+token+"/avatars/"+img, "", nil, nil); r.status != 200 {
		t.Errorf("share link fetches persona image: %d", r.status)
	}
	if r := anon.send("GET", "/api/avatars/"+img, "", nil, nil); r.status != 401 {
		t.Errorf("signed out fetches persona image: %d", r.status)
	}

	// Someone signed in but not in the workspace can't see the persona's picture, though they can
	// see people's; a share link can't see a person's.
	if r := outsider.send("GET", "/api/avatars/"+img, "", nil, nil); r.status != 404 {
		t.Errorf("non-member fetches persona image: %d", r.status)
	}
	editor.must(200, "PUT", "/api/me/avatar", json.RawMessage("null"))
	third = editor.postImage(200, "/api/me/avatar/image", photo(t, 50, 80))["avatar"].(map[string]any)["image"].(string)
	if r := outsider.send("GET", "/api/avatars/"+third, "", nil, nil); r.status != 200 {
		t.Errorf("non-member fetches a person's image: %d", r.status)
	}
	if r := anon.send("GET", "/api/shared/"+token+"/avatars/"+third, "", nil, nil); r.status != 404 {
		t.Errorf("share link fetches a person's image: %d", r.status)
	}

	// Deleting the persona deletes its picture.
	editor.must(204, "DELETE", acme+"/personas/"+persona, nil)
	if r := viewer.send("GET", "/api/avatars/"+img, "", nil, nil); r.status != 404 {
		t.Errorf("deleted persona's image: %d", r.status)
	}
}
