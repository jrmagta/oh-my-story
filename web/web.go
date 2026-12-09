// Package web serves the single-page app, built by `npm run build` into dist/
// and embedded in the binary, and the user guide, built by `make help` into
// help/. Each holds a committed .gitkeep so the Go build works before they
// have been built; the handler then explains what is missing.
package web

import (
	"bytes"
	"embed"
	"html"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

//go:embed all:dist all:help
var embedded embed.FS

// Dist is the embedded app.
func Dist() fs.FS { return sub("dist") }

// Help is the embedded user guide.
func Help() fs.FS { return sub("help") }

func sub(dir string) fs.FS {
	s, err := fs.Sub(embedded, dir)
	if err != nil {
		panic(err) // the embed pattern guarantees dir exists
	}
	return s
}

// The app needs nothing from other origins: fonts are self-hosted and the API is same-origin.
const csp = "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self'; script-src 'self'; " +
	"connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// The guide is static pages we build (Material for MkDocs and Redoc), which use
// inline scripts and styles and run search in a worker.
const helpCSP = "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
	"script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; " +
	"form-action 'self'; frame-ancestors 'none'"

// Handler serves the app from fsys and the guide from help under /help/,
// where a directory serves its index.html and nothing falls back to the app. Any other path without a
// file extension is an app route, so it gets index.html and the client router
// takes over. A non-empty banner is written into every page as a bar at the top
// and the bottom of the window.
func Handler(fsys, help fs.FS, banner string) http.Handler {
	index, indexErr := fs.ReadFile(fsys, "index.html")
	index = withBanner(index, banner, "")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		// Invite links carry their token in the path; never send it to another site.
		h.Set("Referrer-Policy", "no-referrer")

		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "help" || strings.HasPrefix(name, "help/") {
			serveHelp(w, r, help, strings.TrimPrefix(strings.TrimPrefix(name, "help"), "/"), banner)
			return
		}

		if indexErr != nil {
			http.Error(w, "web UI not built: run `make web`, then rebuild the server", http.StatusServiceUnavailable)
			return
		}
		if name != "" && strings.HasPrefix(path.Base(name), ".") {
			http.NotFound(w, r) // .gitkeep and the like are build plumbing
			return
		}
		if name != "" && name != "index.html" {
			if st, err := fs.Stat(fsys, name); err == nil && !st.IsDir() {
				if strings.HasPrefix(name, "assets/") {
					h.Set("Cache-Control", "public, max-age=31536000, immutable") // content-hashed names
				} else {
					h.Set("Cache-Control", "no-cache")
				}
				http.ServeFileFS(w, r, fsys, name)
				return
			}
			if path.Ext(name) != "" {
				http.NotFound(w, r) // a missing file, not an app route
				return
			}
		}
		h.Set("Cache-Control", "no-cache")
		h.Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(index)
	})
}

// serveHelp serves name, a path inside the guide ("" for its home page).
func serveHelp(w http.ResponseWriter, r *http.Request, fsys fs.FS, name, banner string) {
	h := w.Header()
	h.Set("Content-Security-Policy", helpCSP)
	h.Set("Cache-Control", "no-cache")
	if _, err := fs.Stat(fsys, "index.html"); err != nil {
		http.Error(w, "user guide not built: run `make help`, then rebuild the server", http.StatusNotFound)
		return
	}
	if name == "" {
		name = "."
	}
	st, err := fs.Stat(fsys, name)
	if err == nil && st.IsDir() {
		if !strings.HasSuffix(r.URL.Path, "/") {
			http.Redirect(w, r, r.URL.Path+"/", http.StatusMovedPermanently) // relative links need the slash
			return
		}
		name = path.Join(name, "index.html")
		st, err = fs.Stat(fsys, name)
	}
	if err != nil || st.IsDir() || strings.HasPrefix(path.Base(name), ".") {
		http.NotFound(w, r)
		return
	}
	if banner != "" && path.Ext(name) == ".html" {
		page, err := fs.ReadFile(fsys, name)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		h.Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(withBanner(page, banner, helpBannerStyle))
		return
	}
	http.ServeFileFS(w, r, fsys, name)
}

// The app styles its bars in app.css (its CSP allows no inline styles). The
// guide's pages are not ours to restyle, so they get this sheet with the bars:
// the page moves down under the top bar and up over the bottom one, and the
// guide's sticky header and sidebars stop below the top bar.
const helpBannerStyle = `<style>
.oms-banner { position: fixed; left: 0; right: 0; z-index: 1000; height: 20px; line-height: 20px; padding: 0 8px;
  background: #c8102e; color: #fff; font: 600 12px/20px system-ui, sans-serif; letter-spacing: .04em; text-align: center;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.oms-banner-top { top: 0; } .oms-banner-bottom { bottom: 0; }
body { padding: 20px 0 !important; }
.md-header, .md-tabs { top: 20px !important; }
.md-sidebar { top: calc(2.4rem + 20px) !important; }
</style>`

// withBanner writes the banner bars into page, after <body> and before
// </body>. The text is escaped; an empty banner leaves the page as it is.
func withBanner(page []byte, banner, style string) []byte {
	if banner == "" || page == nil {
		return page
	}
	text := html.EscapeString(banner)
	top := style + `<div class="oms-banner oms-banner-top" role="note">` + text + `</div>`
	bottom := `<div class="oms-banner oms-banner-bottom" aria-hidden="true">` + text + `</div>`
	open := bytes.Index(page, []byte("<body"))
	if open < 0 {
		return page
	}
	gt := bytes.IndexByte(page[open:], '>')
	end := bytes.LastIndex(page, []byte("</body>"))
	if gt < 0 || end < open+gt {
		return page
	}
	at := open + gt + 1
	out := make([]byte, 0, len(page)+len(top)+len(bottom))
	out = append(out, page[:at]...)
	out = append(out, top...)
	out = append(out, page[at:end]...)
	out = append(out, bottom...)
	return append(out, page[end:]...)
}
