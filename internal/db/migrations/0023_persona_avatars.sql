-- +goose Up

-- A persona's avatar (docs/M7.md), shaped like users.avatar: {"style", "seed"}.
-- NULL: the persona's colour dot.
ALTER TABLE personas ADD COLUMN avatar jsonb;

-- +goose Down
ALTER TABLE personas DROP COLUMN avatar;
