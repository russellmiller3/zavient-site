CREATE TABLE IF NOT EXISTS site_search_queries (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  query_norm TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  clicked_path TEXT NOT NULL DEFAULT '',
  clicked_title TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'search' CHECK (event_type IN ('search', 'click', 'zero_result', 'suggestion')),
  source_page TEXT NOT NULL DEFAULT '/',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS site_search_queries_created ON site_search_queries(created_at DESC);
CREATE INDEX IF NOT EXISTS site_search_queries_norm ON site_search_queries(query_norm, created_at DESC);
