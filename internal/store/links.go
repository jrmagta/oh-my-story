package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Link is a URL on a step or node, with an optional title.
type Link struct {
	ID        uuid.UUID  `json:"id"`
	StepID    *uuid.UUID `json:"stepId"` // a step's link
	NodeID    *uuid.UUID `json:"nodeId"` // an objective's or activity's link
	URL       string     `json:"url"`
	Title     string     `json:"title"` // "" when none was given
	AddedBy   *uuid.UUID `json:"addedBy"`
	AdderName string     `json:"adderName"` // "" when that account no longer exists, and on share links
	CreatedAt time.Time  `json:"createdAt"`
}

const linkCols = `l.id, l.step_id, l.node_id, l.url, l.title, l.added_by, coalesce(u.display_name, ''), l.created_at`

const linkFrom = `FROM links l LEFT JOIN users u ON u.id = l.added_by`

func scanLink(row pgx.Row) (Link, error) {
	var l Link
	err := row.Scan(&l.ID, &l.StepID, &l.NodeID, &l.URL, &l.Title, &l.AddedBy, &l.AdderName, &l.CreatedAt)
	return l, notFound(err)
}

// linkEvent is what history, live clients and webhooks get.
func linkEvent(l Link) map[string]any {
	ev := map[string]any{"url": l.URL, "title": l.Title}
	if l.NodeID != nil {
		ev["nodeId"] = l.NodeID
	} else {
		ev["stepId"] = l.StepID
	}
	return ev
}

// AddLink adds a link to a step or node shown on the map. The handler has
// checked url and title.
func (s *Store) AddLink(ctx context.Context, actor, workspaceID, mapID uuid.UUID, o Owner, url, title string) (Link, error) {
	var l Link
	err := s.write(ctx, actor, workspaceID, mapID, func(tx pgx.Tx) ([]change, error) {
		if err := o.check(ctx, tx, mapID); err != nil {
			return nil, err
		}
		id := newID()
		if _, err := tx.Exec(ctx,
			`INSERT INTO links (id, workspace_id, `+o.col()+`, url, title, added_by) VALUES ($1, $2, $3, $4, $5, $6)`,
			id, workspaceID, o.ID, url, title, actor); err != nil {
			return nil, err
		}
		var err error
		if l, err = scanLink(tx.QueryRow(ctx, `SELECT `+linkCols+` `+linkFrom+` WHERE l.id = $1`, id)); err != nil {
			return nil, err
		}
		return o.changes(ctx, tx, change{mapID: mapID, entity: "link", id: id, action: "create", after: linkEvent(l)})
	})
	return l, err
}

// Links lists the live links of a step or node shown on the map, oldest first.
func (s *Store) Links(ctx context.Context, workspaceID, mapID uuid.UUID, o Owner) ([]Link, error) {
	var out []Link
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.CheckMap(ctx, workspaceID, mapID); err != nil {
			return err
		}
		if err := o.check(ctx, tx, mapID); err != nil {
			return err
		}
		var err error
		out, err = collect(ctx, tx, scanLink,
			`SELECT `+linkCols+` `+linkFrom+` WHERE l.`+o.col()+` = $1 AND l.deleted_at IS NULL ORDER BY l.created_at, l.id`, o.ID)
		return err
	})
	return out, err
}

// DeleteLink soft-deletes a link of a step or node shown on the map.
func (s *Store) DeleteLink(ctx context.Context, actor, workspaceID, mapID, id uuid.UUID) error {
	return s.setLinkDeleted(ctx, actor, workspaceID, mapID, id, "delete")
}

// RestoreLink undoes DeleteLink.
func (s *Store) RestoreLink(ctx context.Context, actor, workspaceID, mapID, id uuid.UUID) error {
	return s.setLinkDeleted(ctx, actor, workspaceID, mapID, id, "restore")
}

func (s *Store) setLinkDeleted(ctx context.Context, actor, workspaceID, mapID, id uuid.UUID, action string) error {
	return s.write(ctx, actor, workspaceID, mapID, func(tx pgx.Tx) ([]change, error) {
		deleted := action == "restore" // the state it must be in now
		l, err := scanLink(tx.QueryRow(ctx,
			`SELECT `+linkCols+` `+linkFrom+`
			 WHERE l.id = $1 AND l.workspace_id = $2 AND (l.deleted_at IS NOT NULL) = $3 FOR UPDATE OF l`,
			id, workspaceID, deleted))
		if err != nil {
			return nil, err
		}
		o := StepOwner(uuid.Nil)
		if l.NodeID != nil {
			o = NodeOwner(*l.NodeID)
		} else {
			o.ID = *l.StepID
		}
		if err := o.check(ctx, tx, mapID); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx,
			`UPDATE links SET deleted_at = CASE WHEN $2 THEN NULL ELSE now() END WHERE id = $1`, id, deleted); err != nil {
			return nil, err
		}
		return o.changes(ctx, tx, gone(mapID, "link", id, action, linkEvent(l)))
	})
}

// SharedLinks lists the links of a step or node on a share link's map,
// without who added them: share links show no people.
func (s *Store) SharedLinks(ctx context.Context, tokenHash []byte, o Owner) ([]Link, error) {
	var out []Link
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		mapID, err := sharedMapOf(ctx, tx, tokenHash)
		if err != nil {
			return err
		}
		if err := o.check(ctx, tx, mapID); err != nil {
			return err
		}
		out, err = collect(ctx, tx, scanLink,
			`SELECT `+linkCols+` `+linkFrom+` WHERE l.`+o.col()+` = $1 AND l.deleted_at IS NULL ORDER BY l.created_at, l.id`, o.ID)
		for i := range out {
			out[i].AddedBy, out[i].AdderName = nil, ""
		}
		return err
	})
	return out, err
}
