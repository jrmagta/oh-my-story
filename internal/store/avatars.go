package store

import (
	"context"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
)

// Avatar is a person's generated avatar: a DiceBear style, drawn in the
// browser from the seed. A nil *Avatar means initials.
type Avatar struct {
	Style string `json:"style"`
	Seed  string `json:"seed"`
}

// AvatarStyles are the DiceBear styles people can choose (docs/M7.md); the web
// app's chooser offers the same ids.
var AvatarStyles = []string{"notionists", "notionists-neutral", "open-peeps", "pixel-art", "shapes", "rings"}

// MaxAvatarSeed bounds an avatar's seed, in characters.
const MaxAvatarSeed = 64

var errBadAvatar = fmt.Errorf("%w: avatar needs a known style and a seed of 1 to 64 characters on one line", ErrInvalid)

// Valid reports whether a has a known style and a seed of 1 to 64 printable characters.
func (a Avatar) Valid() bool {
	known := false
	for _, s := range AvatarStyles {
		known = known || a.Style == s
	}
	n := utf8.RuneCountInString(a.Seed)
	return known && n >= 1 && n <= MaxAvatarSeed && utf8.ValidString(a.Seed) && !strings.ContainsFunc(a.Seed, unicode.IsControl)
}

// SetAvatar sets a person's avatar; nil goes back to initials.
func (s *Store) SetAvatar(ctx context.Context, userID uuid.UUID, a *Avatar) error {
	if a != nil && !a.Valid() {
		return errBadAvatar
	}
	tag, err := s.pool.Exec(ctx, `UPDATE users SET avatar = $2, updated_at = now() WHERE id = $1`, userID, a)
	if err == nil && tag.RowsAffected() == 0 {
		err = ErrNotFound
	}
	return err
}
