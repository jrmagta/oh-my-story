package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jrmagta/oh-my-story/internal/jira"
)

// JiraConnection is a workspace's link to Jira, as admins see it. The sealed
// token stays on the server.
type JiraConnection struct {
	BaseURL        string        `json:"baseUrl"`
	FieldOverrides jira.FieldIDs `json:"fieldOverrides"`
	LastCheck      *jira.Check   `json:"lastCheck"`
	UpdatedByName  string        `json:"updatedByName"`
	UpdatedAt      time.Time     `json:"updatedAt"`
	TokenSealed    []byte        `json:"-"`
}

func scanJira(row pgx.Row) (JiraConnection, error) {
	var c JiraConnection
	err := row.Scan(&c.BaseURL, &c.TokenSealed, &c.FieldOverrides, &c.LastCheck, &c.UpdatedByName, &c.UpdatedAt)
	return c, notFound(err)
}

func (s *Store) JiraConnection(ctx context.Context, workspaceID uuid.UUID) (JiraConnection, error) {
	return scanJira(s.pool.QueryRow(ctx,
		`SELECT j.base_url, j.token_sealed, j.field_overrides, j.last_check, coalesce(u.display_name, ''), j.updated_at
		 FROM jira_connections j LEFT JOIN users u ON u.id = j.updated_by WHERE j.workspace_id = $1`, workspaceID))
}

// SaveJiraConnection creates or replaces the workspace's connection.
func (s *Store) SaveJiraConnection(ctx context.Context, actor, workspaceID uuid.UUID, baseURL string, tokenSealed []byte,
	overrides jira.FieldIDs, check jira.Check) (JiraConnection, error) {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO jira_connections (workspace_id, base_url, token_sealed, field_overrides, last_check, updated_by)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 ON CONFLICT (workspace_id) DO UPDATE SET base_url = $2, token_sealed = $3, field_overrides = $4, last_check = $5,
		   updated_by = $6, updated_at = now()`,
		workspaceID, baseURL, tokenSealed, overrides, check, actor)
	if err != nil {
		return JiraConnection{}, err
	}
	return s.JiraConnection(ctx, workspaceID)
}

// SetJiraCheck records a Test connection without changing the settings.
func (s *Store) SetJiraCheck(ctx context.Context, workspaceID uuid.UUID, check jira.Check) (JiraConnection, error) {
	tag, err := s.pool.Exec(ctx, `UPDATE jira_connections SET last_check = $2 WHERE workspace_id = $1`, workspaceID, check)
	if err == nil && tag.RowsAffected() == 0 {
		err = ErrNotFound
	}
	if err != nil {
		return JiraConnection{}, err
	}
	return s.JiraConnection(ctx, workspaceID)
}

func (s *Store) DeleteJiraConnection(ctx context.Context, workspaceID uuid.UUID) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM jira_connections WHERE workspace_id = $1`, workspaceID)
	if err == nil && tag.RowsAffected() == 0 {
		err = ErrNotFound
	}
	return err
}
