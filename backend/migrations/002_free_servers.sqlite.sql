-- One-time free server claims (a user can claim only once, even if the server is deleted later)
CREATE TABLE IF NOT EXISTS free_server_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE,
  server_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
