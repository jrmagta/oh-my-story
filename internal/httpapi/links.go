package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"unicode"

	"github.com/google/uuid"
	"github.com/jrmagta/oh-my-story/internal/auth"
	"github.com/jrmagta/oh-my-story/internal/store"
)

const (
	maxLinkURL   = 2048
	maxLinkTitle = 200
)

func (s *Server) listLinks(owner func(uuid.UUID) store.Owner) func(mapRequest) (int, any, error) {
	return func(q mapRequest) (int, any, error) {
		ls, err := s.store.Links(q.r.Context(), q.ws, q.mapID, owner(q.id))
		return http.StatusOK, ls, err
	}
}

// addLink adds {url, title} to step or node {id}.
func (s *Server) addLink(owner func(uuid.UUID) store.Owner) func(mapRequest) (int, any, error) {
	return func(q mapRequest) (int, any, error) {
		var in struct {
			URL   string `json:"url"`
			Title string `json:"title"`
		}
		if err := readJSON(q.w, q.r, &in); err != nil {
			return 0, nil, err
		}
		u, err := linkURL(in.URL)
		if err != nil {
			return 0, nil, err
		}
		title := oneLine(in.Title)
		if len([]rune(title)) > maxLinkTitle {
			return 0, nil, errBadRequest(fmt.Sprintf("link titles can be at most %d characters", maxLinkTitle))
		}
		l, err := s.store.AddLink(q.r.Context(), q.user, q.ws, q.mapID, owner(q.id), u, title)
		return http.StatusCreated, l, err
	}
}

func (s *Server) deleteLink(q mapRequest) (int, any, error) {
	return 0, nil, s.store.DeleteLink(q.r.Context(), q.user, q.ws, q.mapID, q.id)
}

func (s *Server) restoreLink(q mapRequest) (int, any, error) {
	return 0, nil, s.store.RestoreLink(q.r.Context(), q.user, q.ws, q.mapID, q.id)
}

// sharedLinks lists the links of a step or node on a share link's map. No session needed.
func (s *Server) sharedLinks(owner func(uuid.UUID) store.Owner) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
		id, err := pathUUID(r, "id")
		if err != nil {
			writeError(w, err)
			return
		}
		ls, err := s.store.SharedLinks(r.Context(), auth.HashToken(r.PathValue("token")), owner(id))
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, ls)
	}
}

// linkURL checks a link's address: an absolute http or https URL with a host.
// Other schemes (javascript:, data:, file:) are refused, since the app puts
// it in an href.
func linkURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errBadRequest("a link needs a url")
	}
	if len(raw) > maxLinkURL {
		return "", errBadRequest(fmt.Sprintf("link urls can be at most %d characters", maxLinkURL))
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || strings.ContainsFunc(raw, unicode.IsSpace) {
		return "", errBadRequest("a link must be a full http:// or https:// address")
	}
	return u.String(), nil
}

// oneLine trims s and turns control characters and line breaks into spaces.
func oneLine(s string) string {
	return strings.Join(strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }), " ")
}
