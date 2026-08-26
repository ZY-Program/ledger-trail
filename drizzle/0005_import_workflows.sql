CREATE TABLE import_workflows (
  id TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'committed')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  mapping_key TEXT
);
--> statement-breakpoint
CREATE INDEX import_workflows_expiry_idx ON import_workflows (expires_at);
