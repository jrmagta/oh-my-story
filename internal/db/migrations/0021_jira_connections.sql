-- +goose Up

-- A workspace's connection to Jira Data Center (docs/M6.md). The token is
-- sealed with AES-256-GCM under OMS_JIRA_ENCRYPTION_KEY, bound to the
-- workspace id; it is never sent back. field_overrides are custom field ids an
-- admin chose over the ones found; last_check is the latest Test connection.
CREATE TABLE jira_connections (
    workspace_id    uuid PRIMARY KEY REFERENCES workspaces (id) ON DELETE CASCADE,
    base_url        text NOT NULL,
    token_sealed    bytea NOT NULL,
    field_overrides jsonb NOT NULL DEFAULT '{}',
    last_check      jsonb,
    updated_by      uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE jira_connections;
