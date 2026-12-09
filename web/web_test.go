package web_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/jrmagta/oh-my-story/web"
)

func get(t *testing.T, h http.Handler, path string) (*http.Response, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	res := rec.Result()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func TestHandler(t *testing.T) {
	h := web.Handler(fstest.MapFS{
		"index.html":        {Data: []byte("<html>app</html>")},
		"theme.js":          {Data: []byte("// theme")},
		"assets/app-abc.js": {Data: []byte("console.log(1)")},
		".gitkeep":          {Data: nil},
	}, fstest.MapFS{}, "")

	for _, path := range []string{"/", "/login", "/w/acme/members", "/invites/tok_en-123", "/index.html"} {
		res, body := get(t, h, path)
		if res.StatusCode != 200 || body != "<html>app</html>" || res.Header.Get("Cache-Control") != "no-cache" {
			t.Errorf("%s: %d %q cache=%q, want the app shell", path, res.StatusCode, body, res.Header.Get("Cache-Control"))
		}
		if !strings.Contains(res.Header.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
			t.Errorf("%s: no CSP", path)
		}
		if res.Header.Get("Referrer-Policy") != "no-referrer" {
			t.Errorf("%s: referrer policy %q", path, res.Header.Get("Referrer-Policy"))
		}
	}

	res, body := get(t, h, "/assets/app-abc.js")
	if res.StatusCode != 200 || body != "console.log(1)" || !strings.Contains(res.Header.Get("Cache-Control"), "immutable") {
		t.Errorf("hashed asset: %d %q cache=%q", res.StatusCode, body, res.Header.Get("Cache-Control"))
	}
	if res, _ := get(t, h, "/theme.js"); res.Header.Get("Cache-Control") != "no-cache" {
		t.Errorf("unhashed file cached as %q", res.Header.Get("Cache-Control"))
	}
	for _, path := range []string{"/assets/missing.js", "/.gitkeep", "/favicon.ico"} {
		if res, _ := get(t, h, path); res.StatusCode != 404 {
			t.Errorf("%s: %d, want 404", path, res.StatusCode)
		}
	}
}

func TestHandlerUnbuilt(t *testing.T) {
	res, body := get(t, web.Handler(fstest.MapFS{".gitkeep": {}}, fstest.MapFS{}, ""), "/")
	if res.StatusCode != 503 || !strings.Contains(body, "make web") {
		t.Errorf("unbuilt: %d %q", res.StatusCode, body)
	}
}

func TestHandlerHelp(t *testing.T) {
	h := web.Handler(fstest.MapFS{"index.html": {Data: []byte("<html>app</html>")}}, fstest.MapFS{
		"index.html":              {Data: []byte("<html>guide</html>")},
		"maps/steps/index.html":   {Data: []byte("<html>steps</html>")},
		"assets/main.css":         {Data: []byte("body{}")},
		"assets/external/.hidden": {Data: nil},
	}, "")

	for path, want := range map[string]string{"/help/": "<html>guide</html>", "/help/maps/steps/": "<html>steps</html>", "/help/assets/main.css": "body{}"} {
		res, body := get(t, h, path)
		if res.StatusCode != 200 || body != want {
			t.Errorf("%s: %d %q, want %q", path, res.StatusCode, body, want)
		}
		if csp := res.Header.Get("Content-Security-Policy"); !strings.Contains(csp, "script-src 'self' 'unsafe-inline'") {
			t.Errorf("%s: CSP %q, want the guide's", path, csp)
		}
	}
	for path, loc := range map[string]string{"/help": "/help/", "/help/maps/steps": "/help/maps/steps/"} {
		if res, _ := get(t, h, path); res.StatusCode != 301 || res.Header.Get("Location") != loc {
			t.Errorf("%s: %d to %q, want a redirect to %s", path, res.StatusCode, res.Header.Get("Location"), loc)
		}
	}
	// Nothing under /help/ falls back to the app shell.
	for _, path := range []string{"/help/nope/", "/help/nope", "/help/assets/external/.hidden"} {
		if res, _ := get(t, h, path); res.StatusCode != 404 {
			t.Errorf("%s: %d, want 404", path, res.StatusCode)
		}
	}
	// The app keeps its strict policy.
	if res, _ := get(t, h, "/login"); strings.Contains(res.Header.Get("Content-Security-Policy"), "unsafe-inline") {
		t.Errorf("app CSP loosened: %q", res.Header.Get("Content-Security-Policy"))
	}
}

func TestHandlerHelpUnbuilt(t *testing.T) {
	res, body := get(t, web.Handler(fstest.MapFS{"index.html": {Data: []byte("<html>app</html>")}}, fstest.MapFS{".gitkeep": {}}, ""), "/help/")
	if res.StatusCode != 404 || !strings.Contains(body, "make help") {
		t.Errorf("unbuilt guide: %d %q", res.StatusCode, body)
	}
}

func TestHandlerBanner(t *testing.T) {
	h := web.Handler(fstest.MapFS{
		"index.html": {Data: []byte(`<html><body class="x"><div id="root"></div></body></html>`)},
	}, fstest.MapFS{
		"index.html":      {Data: []byte("<html><body><p>guide</p></body></html>")},
		"assets/main.css": {Data: []byte("body{}")},
	}, "OFFICIAL <SENSITIVE>")

	const top = `<div class="oms-banner oms-banner-top" role="note">OFFICIAL &lt;SENSITIVE&gt;</div>`
	const bottom = `<div class="oms-banner oms-banner-bottom" aria-hidden="true">OFFICIAL &lt;SENSITIVE&gt;</div>`
	_, body := get(t, h, "/w/acme")
	if body != `<html><body class="x">`+top+`<div id="root"></div>`+bottom+`</body></html>` {
		t.Errorf("app shell: %q", body)
	}
	_, body = get(t, h, "/help/")
	if !strings.Contains(body, "<style>") || !strings.Contains(body, top+"<p>guide</p>"+bottom+"</body>") {
		t.Errorf("guide page: %q", body)
	}
	if _, body = get(t, h, "/help/assets/main.css"); body != "body{}" {
		t.Errorf("guide asset changed: %q", body)
	}
}
