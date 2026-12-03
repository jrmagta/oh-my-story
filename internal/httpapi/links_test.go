package httpapi_test

import (
	"strings"
	"testing"
)

func TestLinks(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	b := buildMap(owner)
	editor, _ := h.join(owner, "ed@example.com", "editor")
	commenter, _ := h.join(owner, "co@example.com", "commenter")
	viewer, _ := h.join(owner, "vi@example.com", "viewer")
	step := str(owner.must(201, "POST", b.path+"/steps", map[string]any{"title": "Sign up", "activityId": b.act1}).body, "step", "id")
	stepLinks := b.path + "/steps/" + step + "/links"

	// Editors add links; the title is optional and kept on one line.
	spec := editor.must(201, "POST", stepLinks, map[string]any{"url": " https://wiki.example.com/sign-up?x=1#top ", "title": " Sign-up\nspec "}).body
	if str(spec, "url") != "https://wiki.example.com/sign-up?x=1#top" || str(spec, "title") != "Sign-up spec" ||
		str(spec, "stepId") != step || spec["nodeId"] != nil || str(spec, "adderName") == "" {
		t.Errorf("added = %v", spec)
	}
	pr := editor.must(201, "POST", stepLinks, map[string]any{"url": "http://git.example.com/pr/7"}).body
	if str(pr, "title") != "" {
		t.Errorf("untitled = %v", pr)
	}
	commenter.must(403, "POST", stepLinks, map[string]any{"url": "https://example.com"})
	viewer.must(403, "POST", stepLinks, map[string]any{"url": "https://example.com"})

	// Only full http and https addresses: anything else could run in an href.
	for _, u := range []string{"", "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "example.com", "https://", "//example.com/x",
		"https://exa mple.com", "https://example.com/" + strings.Repeat("a", 2048)} {
		if r := editor.do("POST", stepLinks, map[string]any{"url": u}); r.status != 400 {
			t.Errorf("url %.40q: status %d", u, r.status)
		}
	}
	editor.must(400, "POST", stepLinks, map[string]any{"url": "https://example.com", "title": strings.Repeat("t", 201)})
	editor.must(400, "POST", stepLinks, map[string]any{"url": "https://example.com", "extra": 1})

	// Listed oldest first, and counted on the step apart from its files.
	if r := viewer.must(200, "GET", stepLinks, nil); len(r.list) != 2 || str(r.list[0], "id") != str(spec, "id") {
		t.Errorf("links = %s", r.raw)
	}
	s := owner.must(200, "GET", b.path, nil).body["steps"].([]any)[0].(map[string]any)
	if s["linkCount"] != 2.0 || s["attachmentCount"] != 0.0 {
		t.Errorf("step = %v", s)
	}

	// Objectives and activities have links of their own.
	nodeLinks := b.path + "/nodes/" + b.act1 + "/links"
	editor.must(201, "POST", nodeLinks, map[string]any{"url": "https://design.example.com/flows", "title": "Flows"})
	if r := viewer.must(200, "GET", nodeLinks, nil); len(r.list) != 1 || str(r.list[0], "nodeId") != b.act1 {
		t.Errorf("node links = %s", r.raw)
	}
	for _, n := range owner.must(200, "GET", b.path, nil).body["nodes"].([]any) {
		want := 0.0
		if str(n, "id") == b.act1 {
			want = 1
		}
		if n.(map[string]any)["linkCount"] != want {
			t.Errorf("node %s linkCount = %v", str(n, "title"), n.(map[string]any)["linkCount"])
		}
	}

	// Another map's id, or another workspace's, reaches nothing.
	other := buildMap(owner)
	owner.must(404, "GET", other.path+"/steps/"+step+"/links", nil)
	owner.must(404, "DELETE", other.path+"/links/"+str(spec, "id"), nil)
	owner.must(201, "POST", "/api/workspaces", map[string]string{"name": "Beta", "slug": "beta"})
	owner.must(404, "DELETE", "/api/workspaces/beta/maps/"+b.path[strings.LastIndex(b.path, "/")+1:]+"/links/"+str(spec, "id"), nil)

	// Delete with undo; history names the link, in the step's history too.
	viewer.must(403, "DELETE", b.path+"/links/"+str(pr, "id"), nil)
	editor.must(204, "DELETE", b.path+"/links/"+str(pr, "id"), nil)
	if r := viewer.must(200, "GET", stepLinks, nil); len(r.list) != 1 {
		t.Errorf("after delete: %s", r.raw)
	}
	editor.must(404, "DELETE", b.path+"/links/"+str(pr, "id"), nil)
	editor.must(204, "POST", b.path+"/links/"+str(pr, "id")+"/restore", nil)
	es, _ := entries(owner.must(200, "GET", b.path+"/steps/"+step+"/history?limit=3", nil))
	if len(es) != 3 || es[0].entity != "link" || es[0].action != "restore" || es[1].action != "delete" || es[1].before["url"] != "http://git.example.com/pr/7" ||
		es[2].action != "create" {
		t.Errorf("step history: %+v", es)
	}
	if es, _ := entries(owner.must(200, "GET", b.path+"/nodes/"+b.act1+"/history?limit=1", nil)); len(es) != 1 || es[0].entity != "link" || es[0].after["title"] != "Flows" {
		t.Errorf("node history: %+v", es)
	}

	// A link goes and comes back with its step.
	owner.must(204, "DELETE", b.path+"/steps/"+step, nil)
	owner.must(404, "GET", stepLinks, nil)
	owner.must(200, "POST", b.path+"/steps/"+step+"/restore", nil)
	if r := viewer.must(200, "GET", stepLinks, nil); len(r.list) != 2 {
		t.Errorf("after restoring the step: %s", r.raw)
	}

	// Write tokens add links; read tokens only list them.
	write := str(owner.must(201, "POST", acme+"/api-tokens", map[string]any{"name": "w", "scope": "write"}).body, "token")
	read := str(owner.must(201, "POST", acme+"/api-tokens", map[string]any{"name": "r", "scope": "read"}).body, "token")
	h.tokenClient(write).must(201, "POST", stepLinks, map[string]any{"url": "https://ci.example.com/run/1"})
	h.tokenClient(read).must(403, "POST", stepLinks, map[string]any{"url": "https://ci.example.com/run/2"})
	h.tokenClient(read).must(200, "GET", stepLinks, nil)
}

func TestSharedLinks(t *testing.T) {
	h := newHarness(t, harnessOpts{})
	owner := h.bootstrap()
	a := buildMap(owner)
	b := buildMap(owner)
	here := str(owner.must(201, "POST", a.path+"/steps", map[string]any{"title": "Sign up", "activityId": a.act1}).body, "step", "id")
	there := str(owner.must(201, "POST", b.path+"/steps", map[string]any{"title": "Pay", "activityId": b.act1}).body, "step", "id")
	owner.must(201, "POST", a.path+"/steps/"+here+"/links", map[string]any{"url": "https://wiki.example.com/a", "title": "Spec"})
	owner.must(201, "POST", a.path+"/nodes/"+a.act1+"/links", map[string]any{"url": "https://wiki.example.com/act"})
	owner.must(201, "POST", b.path+"/steps/"+there+"/links", map[string]any{"url": "https://wiki.example.com/b"})
	link := owner.must(201, "POST", a.path+"/share-links", map[string]any{})
	url := str(link.body, "url")
	shared := "/api/shared/" + url[strings.LastIndex(url, "/s/")+3:]
	anon := h.client()

	// The link lists its own map's links, without who added them.
	r := anon.must(200, "GET", shared+"/steps/"+here+"/links", nil)
	if len(r.list) != 1 || str(r.list[0], "title") != "Spec" || r.list[0].(map[string]any)["addedBy"] != nil || str(r.list[0], "adderName") != "" {
		t.Errorf("shared step links = %s", r.raw)
	}
	if r := anon.must(200, "GET", shared+"/nodes/"+a.act1+"/links", nil); len(r.list) != 1 {
		t.Errorf("shared node links = %s", r.raw)
	}
	// Another map's step and node are out of reach, as is a made-up token.
	anon.must(404, "GET", shared+"/steps/"+there+"/links", nil)
	anon.must(404, "GET", shared+"/nodes/"+b.act1+"/links", nil)
	anon.must(404, "GET", "/api/shared/not-a-token/steps/"+here+"/links", nil)
}
