package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jrmagta/oh-my-story/internal/auth"
	"github.com/jrmagta/oh-my-story/internal/avatarimg"
	"github.com/jrmagta/oh-my-story/internal/store"
)

// readAvatarImage reads an uploaded picture (the body's bytes, as
// application/octet-stream like attachments) and makes it an avatar image.
func (s *Server) readAvatarImage(w http.ResponseWriter, r *http.Request) (store.AvatarUpload, error) {
	if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/octet-stream") {
		return store.AvatarUpload{}, errBadRequest("send the image's bytes as the body, with Content-Type: application/octet-stream")
	}
	release, err := s.transfer(r.Context())
	if err != nil {
		return store.AvatarUpload{}, err
	}
	defer release()
	data, err := readFile(w, r, avatarimg.MaxBytes)
	if err != nil {
		return store.AvatarUpload{}, err
	}
	out, ct, err := avatarimg.Process(data)
	if errors.Is(err, avatarimg.ErrType) || errors.Is(err, avatarimg.ErrImage) || errors.Is(err, avatarimg.ErrLarge) {
		return store.AvatarUpload{}, errBadRequest(err.Error())
	}
	return store.AvatarUpload{Data: out, ContentType: ct}, err
}

// postMyAvatarImage makes an uploaded picture the caller's avatar.
func (s *Server) postMyAvatarImage(w http.ResponseWriter, r *http.Request, u store.User) {
	up, err := s.readAvatarImage(w, r)
	if err != nil {
		writeError(w, err)
		return
	}
	a, err := s.store.SetAvatarImage(r.Context(), u.ID, up)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"avatar": a})
}

// postPersonaAvatarImage makes an uploaded picture persona {id}'s avatar.
func (s *Server) postPersonaAvatarImage(q mapRequest) (int, any, error) {
	up, err := s.readAvatarImage(q.w, q.r)
	if err != nil {
		return 0, nil, err
	}
	p, err := s.store.SetPersonaAvatarImage(q.r.Context(), q.user, q.ws, q.id, up)
	return http.StatusOK, p, err
}

// deleteMemberAvatarImage lets an admin take away a member's uploaded picture.
func (s *Server) deleteMemberAvatarImage(w http.ResponseWriter, r *http.Request, _ store.User, m store.Membership) {
	target, err := pathUUID(r, "userId")
	if err != nil {
		writeError(w, err)
		return
	}
	if err := s.store.ClearMemberAvatarImage(r.Context(), m.ID, target); err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getAvatarImage sends an uploaded avatar to someone signed in.
func (s *Server) getAvatarImage(w http.ResponseWriter, r *http.Request, u store.User) {
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, err)
		return
	}
	up, err := s.store.AvatarImage(r.Context(), u.ID, id)
	if err != nil {
		writeError(w, err)
		return
	}
	serveAvatar(w, up)
}

// sharedAvatarImage sends a persona's uploaded avatar to a share link of its workspace.
func (s *Server) sharedAvatarImage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	id, err := pathUUID(r, "id")
	if err != nil {
		writeError(w, err)
		return
	}
	up, err := s.store.SharedAvatarImage(r.Context(), auth.HashToken(r.PathValue("token")), id)
	if err != nil {
		writeError(w, err)
		return
	}
	serveAvatar(w, up)
}

// serveAvatar sends an image we encoded ourselves. A new upload gets a new
// id, so an image never changes and is cached for good.
func serveAvatar(w http.ResponseWriter, up store.AvatarUpload) {
	h := w.Header()
	h.Set("Content-Type", up.ContentType)
	h.Set("Content-Length", strconv.Itoa(len(up.Data)))
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	h.Set("Cache-Control", "private, max-age=31536000, immutable")
	_, _ = w.Write(up.Data)
}
