CREATE TABLE IF NOT EXISTS ask_ai_voice_limits (
  key TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  requests INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ask_ai_voice_expiry ON ask_ai_voice_limits (minute);
