package store

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Persona is someone a map serves. Personas are shared by the workspace's
// maps and link to objectives.
type Persona struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Colour      string    `json:"colour"`
	// Avatar is drawn in place of the colour dot; null shows the dot.
	Avatar *Avatar `json:"avatar"`
}

const personaCols = `id, name, description, colour, avatar`

func scanPersona(row pgx.Row) (Persona, error) {
	var per Persona
	err := row.Scan(&per.ID, &per.Name, &per.Description, &per.Colour, &per.Avatar)
	return per, notFound(err)
}

// Personas lists the workspace's personas by name.
func (s *Store) Personas(ctx context.Context, workspaceID uuid.UUID) ([]Persona, error) {
	return collect(ctx, s.pool, scanPersona,
		`SELECT `+personaCols+` FROM personas WHERE workspace_id = $1 ORDER BY name, id`, workspaceID)
}

// CreatePersona returns ErrConflict when the workspace has a persona of that name,
// ignoring case.
func (s *Store) CreatePersona(ctx context.Context, actor, workspaceID uuid.UUID, name, description, colour string) (Persona, error) {
	per := Persona{ID: newID(), Name: name, Description: description, Colour: colour}
	err := s.write(ctx, actor, workspaceID, uuid.Nil, func(tx pgx.Tx) ([]change, error) {
		if _, err := tx.Exec(ctx, `INSERT INTO personas (id, workspace_id, name, description, colour) VALUES ($1, $2, $3, $4, $5)`,
			per.ID, workspaceID, per.Name, per.Description, per.Colour); err != nil {
			return nil, err
		}
		return []change{created(uuid.Nil, "persona", per.ID, per)}, nil
	})
	return per, err
}

type PersonaPatch struct {
	Name, Description, Colour *string
}

func (s *Store) UpdatePersona(ctx context.Context, actor, workspaceID, personaID uuid.UUID, p PersonaPatch) (Persona, error) {
	var per Persona
	err := s.write(ctx, actor, workspaceID, uuid.Nil, func(tx pgx.Tx) ([]change, error) {
		before, err := scanPersona(tx.QueryRow(ctx,
			`SELECT `+personaCols+` FROM personas WHERE id = $1 AND workspace_id = $2 FOR UPDATE`, personaID, workspaceID))
		if err != nil {
			return nil, err
		}
		if per, err = scanPersona(tx.QueryRow(ctx,
			`UPDATE personas SET name = COALESCE($2, name), description = COALESCE($3, description),
			   colour = COALESCE($4, colour), updated_at = now()
			 WHERE id = $1 RETURNING `+personaCols, personaID, p.Name, p.Description, p.Colour)); err != nil {
			return nil, err
		}
		if c, ok := updated(uuid.Nil, "persona", personaID, "update", before, per); ok {
			return []change{c}, nil
		}
		return nil, nil
	})
	return per, err
}

// SetPersonaAvatar sets a persona's generated avatar; nil goes back to its
// colour dot. The change is a persona update event, so open maps and webhooks
// get it.
func (s *Store) SetPersonaAvatar(ctx context.Context, actor, workspaceID, personaID uuid.UUID, a *Avatar) (Persona, error) {
	if a != nil && !a.validChoice() {
		return Persona{}, errBadAvatar
	}
	return s.setPersonaAvatar(ctx, actor, workspaceID, personaID, func(pgx.Tx) (*Avatar, error) { return a, nil })
}

// SetPersonaAvatarImage makes an uploaded image the persona's avatar.
func (s *Store) SetPersonaAvatarImage(ctx context.Context, actor, workspaceID, personaID uuid.UUID, up AvatarUpload) (Persona, error) {
	return s.setPersonaAvatar(ctx, actor, workspaceID, personaID, func(tx pgx.Tx) (*Avatar, error) {
		return insertImage(ctx, tx, workspaceID, up)
	})
}

// setPersonaAvatar points the persona at the avatar made gives, once the
// persona is known to be in the workspace, and deletes the image it replaces.
func (s *Store) setPersonaAvatar(ctx context.Context, actor, workspaceID, personaID uuid.UUID, made func(pgx.Tx) (*Avatar, error)) (Persona, error) {
	var per Persona
	err := s.write(ctx, actor, workspaceID, uuid.Nil, func(tx pgx.Tx) ([]change, error) {
		before, err := scanPersona(tx.QueryRow(ctx,
			`SELECT `+personaCols+` FROM personas WHERE id = $1 AND workspace_id = $2 FOR UPDATE`, personaID, workspaceID))
		if err != nil {
			return nil, err
		}
		a, err := made(tx)
		if err != nil {
			return nil, err
		}
		if per, err = scanPersona(tx.QueryRow(ctx,
			`UPDATE personas SET avatar = $2, updated_at = now() WHERE id = $1 RETURNING `+personaCols, personaID, a)); err != nil {
			return nil, err
		}
		if err := dropReplacedImage(ctx, tx, before.Avatar, a); err != nil {
			return nil, err
		}
		if c, ok := updated(uuid.Nil, "persona", personaID, "update", before, per); ok {
			return []change{c}, nil
		}
		return nil, nil
	})
	return per, err
}

// DeletePersona removes a persona from the workspace and from every objective
// it is linked to. The one persona event says so; clients drop the id from
// their objectives.
func (s *Store) DeletePersona(ctx context.Context, actor, workspaceID, personaID uuid.UUID) error {
	return s.write(ctx, actor, workspaceID, uuid.Nil, func(tx pgx.Tx) ([]change, error) {
		var name string
		var a *Avatar
		err := tx.QueryRow(ctx, `DELETE FROM personas WHERE id = $1 AND workspace_id = $2 RETURNING name, avatar`, personaID, workspaceID).
			Scan(&name, &a)
		if err != nil {
			return nil, notFound(err)
		}
		if err := dropReplacedImage(ctx, tx, a, nil); err != nil {
			return nil, err
		}
		return []change{gone(uuid.Nil, "persona", personaID, "delete", map[string]any{"name": name})}, nil
	})
}
