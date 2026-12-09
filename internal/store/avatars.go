package store

import (
	"context"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Avatar is a person's or persona's picture: a DiceBear style drawn in the
// browser from the seed, or an uploaded image (served at /api/avatars/{image}).
// A nil *Avatar means initials, or a persona's colour dot.
type Avatar struct {
	Style string     `json:"style,omitempty"`
	Seed  string     `json:"seed,omitempty"`
	Image *uuid.UUID `json:"image,omitempty"`
}

// AvatarStyles are the DiceBear styles people can choose (docs/M7.md); the web
// app's chooser offers the same ids.
var AvatarStyles = []string{"notionists", "notionists-neutral", "open-peeps", "pixel-art", "shapes", "rings"}

// MaxAvatarSeed bounds an avatar's seed, in characters.
const MaxAvatarSeed = 64

var errBadAvatar = fmt.Errorf("%w: avatar needs a known style and a seed of 1 to 64 characters on one line", ErrInvalid)

// validChoice reports whether a is a generated avatar someone may choose: a
// known style and a seed of 1 to 64 printable characters. Images come only
// from uploads.
func (a Avatar) validChoice() bool {
	known := false
	for _, s := range AvatarStyles {
		known = known || a.Style == s
	}
	n := utf8.RuneCountInString(a.Seed)
	return a.Image == nil && known && n >= 1 && n <= MaxAvatarSeed && utf8.ValidString(a.Seed) &&
		!strings.ContainsFunc(a.Seed, unicode.IsControl)
}

// AvatarUpload is an image ready to store: avatarimg.Process's output.
type AvatarUpload struct {
	Data        []byte
	ContentType string
}

// dropReplacedImage deletes old's uploaded image once now no longer uses it.
func dropReplacedImage(ctx context.Context, tx pgx.Tx, old, now *Avatar) error {
	if old == nil || old.Image == nil || (now != nil && now.Image != nil && *now.Image == *old.Image) {
		return nil
	}
	_, err := tx.Exec(ctx, `DELETE FROM avatar_images WHERE id = $1`, *old.Image)
	return err
}

// insertImage stores an upload; workspaceID is uuid.Nil for a person's.
func insertImage(ctx context.Context, tx pgx.Tx, workspaceID uuid.UUID, up AvatarUpload) (*Avatar, error) {
	id := newID()
	var ws *uuid.UUID
	if workspaceID != uuid.Nil {
		ws = &workspaceID
	}
	if _, err := tx.Exec(ctx, `INSERT INTO avatar_images (id, workspace_id, data, content_type) VALUES ($1, $2, $3, $4)`,
		id, ws, up.Data, up.ContentType); err != nil {
		return nil, err
	}
	return &Avatar{Image: &id}, nil
}

// setUserAvatar points the user at a, deleting the image it replaces.
func setUserAvatar(ctx context.Context, tx pgx.Tx, userID uuid.UUID, a *Avatar) error {
	var old *Avatar
	if err := tx.QueryRow(ctx, `SELECT avatar FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&old); err != nil {
		return notFound(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET avatar = $2, updated_at = now() WHERE id = $1`, userID, a); err != nil {
		return err
	}
	return dropReplacedImage(ctx, tx, old, a)
}

// SetAvatar sets a person's generated avatar; nil goes back to initials.
func (s *Store) SetAvatar(ctx context.Context, userID uuid.UUID, a *Avatar) error {
	if a != nil && !a.validChoice() {
		return errBadAvatar
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return setUserAvatar(ctx, tx, userID, a) })
}

// SetAvatarImage makes an uploaded image the person's avatar.
func (s *Store) SetAvatarImage(ctx context.Context, userID uuid.UUID, up AvatarUpload) (*Avatar, error) {
	var a *Avatar
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) (err error) {
		if a, err = insertImage(ctx, tx, uuid.Nil, up); err != nil {
			return err
		}
		return setUserAvatar(ctx, tx, userID, a)
	})
	return a, err
}

// ClearMemberAvatarImage takes away a member's uploaded image, for an admin;
// they go back to initials. A generated avatar is left as it is.
func (s *Store) ClearMemberAvatarImage(ctx context.Context, workspaceID, userID uuid.UUID) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var a *Avatar
		err := tx.QueryRow(ctx,
			`SELECT u.avatar FROM users u JOIN workspace_members m ON m.user_id = u.id AND m.workspace_id = $1
			 WHERE u.id = $2 FOR UPDATE OF u`, workspaceID, userID).Scan(&a)
		if err != nil {
			return notFound(err)
		}
		if a == nil || a.Image == nil {
			return nil
		}
		return setUserAvatar(ctx, tx, userID, nil)
	})
}

// AvatarImage is an uploaded image's bytes, for someone signed in: a person's
// for anyone, a persona's only for members of its workspace.
func (s *Store) AvatarImage(ctx context.Context, userID, id uuid.UUID) (AvatarUpload, error) {
	var up AvatarUpload
	err := s.pool.QueryRow(ctx,
		`SELECT data, content_type FROM avatar_images i WHERE id = $1
		   AND (workspace_id IS NULL OR EXISTS (SELECT 1 FROM workspace_members m WHERE m.workspace_id = i.workspace_id AND m.user_id = $2))`,
		id, userID).Scan(&up.Data, &up.ContentType)
	return up, notFound(err)
}

// SharedAvatarImage is a persona's image for a live share link to a map of
// its workspace. People's images are never shown on share links.
func (s *Store) SharedAvatarImage(ctx context.Context, tokenHash []byte, id uuid.UUID) (AvatarUpload, error) {
	var up AvatarUpload
	err := s.pool.QueryRow(ctx,
		`SELECT i.data, i.content_type FROM avatar_images i WHERE i.id = $2 AND EXISTS (
		   SELECT 1 FROM share_links l JOIN maps m ON m.id = l.map_id
		   WHERE l.token_hash = $1 AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > now())
		     AND m.deleted_at IS NULL AND m.workspace_id = i.workspace_id)`,
		tokenHash, id).Scan(&up.Data, &up.ContentType)
	return up, notFound(err)
}
