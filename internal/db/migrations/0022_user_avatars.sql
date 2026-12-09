-- +goose Up

-- A person's avatar (docs/M7.md): {"style": "...", "seed": "..."}, a DiceBear
-- style drawn in the browser. NULL: initials. The server checks the shape.
-- avatar_url was never set or read.
ALTER TABLE users ADD COLUMN avatar jsonb;
ALTER TABLE users DROP COLUMN avatar_url;

-- +goose Down
ALTER TABLE users ADD COLUMN avatar_url text;
ALTER TABLE users DROP COLUMN avatar;
