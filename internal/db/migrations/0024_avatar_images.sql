-- +goose Up

-- Uploaded avatar pictures (docs/M7.md), already cropped to a 256 px square
-- and re-encoded. A user or persona points at one with {"image": id} in its
-- avatar. A persona's records its workspace, which goes with it; a person's
-- has none. Images never change: a new upload is a new row.
CREATE TABLE avatar_images (
    id           uuid PRIMARY KEY,
    workspace_id uuid REFERENCES workspaces (id) ON DELETE CASCADE,
    data         bytea NOT NULL,
    content_type text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE avatar_images;
