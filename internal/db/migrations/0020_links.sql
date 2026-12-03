-- +goose Up

-- Links on a step or a node (objective or activity): exactly one. Deleting is
-- soft, for undo, like files.
CREATE TABLE links (
    id           uuid PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    step_id      uuid REFERENCES steps (id) ON DELETE CASCADE,
    node_id      uuid REFERENCES nodes (id) ON DELETE CASCADE,
    url          text NOT NULL,
    title        text NOT NULL DEFAULT '',
    added_by     uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    deleted_at   timestamptz,
    CONSTRAINT links_one_owner CHECK (num_nonnulls(step_id, node_id) = 1)
);
CREATE INDEX links_step_id ON links (step_id) WHERE step_id IS NOT NULL;
CREATE INDEX links_node_id ON links (node_id) WHERE node_id IS NOT NULL;

-- +goose Down
DROP TABLE links;
