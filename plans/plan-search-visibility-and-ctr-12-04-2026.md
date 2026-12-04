# Plan: Search & AI Visibility Engine, Reusable Skill, and Zavient + Zarlent CTR Ship

Date: 2026-12-04
Mode: `/pres` (Plan -> Red-team -> Execute -> Ship)

## Goal
Turn search impressions into high-intent consulting/brokerage clicks and AI-answer citations across `zavient.com` and `zarlent.com` by:
1. Shipping `zavient.com` SERP CTR overhaul live (`origin master`).
2. Running the same GSC-backed + live-SERP CTR overhaul on `zarlent.com`, enforcing `<= 60` char `<title>` and `120-160` char `description` in `check-seo.mjs`, and deploying to Cloudflare Pages (`--branch=website-import`).
3. Packaging both workflows (GSC/SERP CTR + full a–g ChatGPT/Google AI Overview/Organic SERP visibility tracker & optimizer) into a tested, reusable global skill (`search-visibility`) across Claude, Antigravity, and Codex.
4. Running a live baseline on `zavient.com` (buyer-intent queries + fan-out -> ChatGPT + Google AI Overview + Organic SERP -> company/rank tracking -> winning-page teardown notes -> verified page improvements -> dated changelog), proving the loop end-to-end.

## Phases & Gates

### Phase 1 — Push `zavient.com` Live (A)
- Push commit `81b0ad8` to `origin master`.
- Verify live Cloudflare deployment responds HTTP 200 with updated `<= 60` char `<title>` and proof-led `<meta name="description">`.
- Gate: live curl check confirms updated tags on `/` and `/ai-consulting/ai-consulting-services.html`.

### Phase 2 — `zarlent.com` GSC + SERP CTR Overhaul & Deploy (B)
- Ingest `~/Downloads/zarlent.com-Performance-on-Search-2026-11-29.zip` (`Pages.csv` + `Queries.csv`: 1,607 impressions, 5 clicks, 0.31% CTR).
- Pull live Google SERPs for the top 20 high-impression / high-intent `zarlent.com` queries (including pos 5–10 zero-click deal pages and core commercial seller pages).
- Add `seo_title` frontmatter support in `Zarlent/build.mjs` so `<title>` stays `<= 60` chars while `<h1>` stays the searcher's question.
- Rewrite `<title>` (`<= 60` chars) and stat-led `<meta name="description">` (`120-160` chars) across all 193 indexable Zarlent pages (preserving all anti-circumvention rules and `{{TOKENS}}`).
- Upgrade R6 in `Zarlent/check-seo.mjs` (`maxTitle: 60`, `minDescription: 120`, `maxDescription: 160`) and add a deliberate 61-char title fault test in `Zarlent/test-check-seo.mjs`.
- Gate: `node make-dist.mjs && node test-webmcp.mjs && node test-check-seo.mjs && node test-anti-circumvention.mjs` all exit 0.
- Deploy with `wrangler pages deploy dist --project-name=zarlent-web --branch=website-import --commit-dirty=true` and verify live canonical + noindex on `pages.dev`.

### Phase 3 — Reusable `search-visibility` Skill & Engine (a–g + GSC/SERP CTR)
Build `~/.claude/skills/search-visibility/` (mirrored to `~/.gemini/config/skills/search-visibility/`):
- `SKILL.md`: Complete playbook covering GSC ingestion (CSV/ZIP + optional GSC API + ranked_keywords fallback; explicit note that Cloudflare cannot provide Google search queries), SERP CTR audit, and the a–g AI Visibility + SEO loop.
- `scripts/gsc_audit.py`: Ingests GSC `.zip`/`Pages.csv`/`Queries.csv` (or `dataforseo.google.domain.ranked_keywords`), ranks highest-leverage low-CTR pos 1–15 pages and uncovered queries, flags truncated titles and stat-less descriptions.
- `scripts/fanout.py` (steps a & b): Reads a site's page inventory + target buyer phrases and generates a structured query set with high-intent buyer fan-out variants (problem, pricing/cost, comparison, rules/compliance, vendor/advisor selection).
- `scripts/run_visibility.py` (step c): Resumable, budget-capped parallel runner calling:
  - `dataforseo.x.serp-google-organic-live-advanced` (captures BOTH Organic Top 10 AND Google AI Overview text + cited sources in one `$0.002` call)
  - `treg.ai-search.chatgpt.scrape` (captures live ChatGPT web-search answer + cited sources, capped at `$0.01`/call)
- `scripts/track_entities.py` (step d): Extracts every cited domain, cited URL, organic rank (#1–#10), Google AI Overview citation & brand mention rank, and ChatGPT citation & company/brand mention order (`1st`, `2nd`, `3rd` named); outputs structured `summary.json` + Markdown leaderboard.
- `scripts/analyze_winners.py` (step e): Fetches top-ranking / most-cited competitor URLs (via `parallel.web.extract` with HTTP fallback), extracts structured competitive notes (title pattern, H1/first-screen answer, word count, tables, numbers/stats density, freshness dates, schema types, concrete gaps vs our target page).
- `scripts/changelog.py` (step g): Appends dated change entries (`changelog.jsonl`) with page, exact change, hypothesis, and baseline metrics; diffs any two runs (`Run N` vs `Run N-1`) across Organic rank, AI Overview citation, ChatGPT mention, and GSC CTR.
- `tests/test_search_visibility.py`: Unit & integration tests with fixture SERPs, ChatGPT responses, GSC ZIPs, and two-run diffs verifying every step (a–g) passes and deliberate faults fail.
- Gate: `python3 -m unittest discover -s ~/.claude/skills/search-visibility/tests -v` 100% green.

### Phase 4 — Live Baseline Run, Winner Notes & Page Improvements on `zavient.com` (steps a–g live)
- Generate high-intent buyer query set + fan-out for `zavient.com` (`docs/search-visibility/queries.json`, 24 high-intent queries across consulting, finance/AP, legal, PE, and governance).
- Run `run_visibility.py` live across Google Organic + AI Overview + ChatGPT web search (budget cap `$0.40`).
- Run `track_entities.py` to build the `2026-12-04` company/rank baseline.
- Run `analyze_winners.py` on the top 8 most-cited / highest-ranking competitor pages and save structured winner notes.
- Apply concrete, verified page improvements to top target `zavient.com` pages based on the winner teardown notes (strictly sourced, passing H1–H8 and all 214+ tests).
- Log every change with date (`2026-12-04`) in `docs/search-visibility/changelog.jsonl` via `changelog.py`.
- Gate: `npm run build` (214+ tests green), commit, and push to `origin master`.

## Red-Team Review & Patches (Phase 2)
1. **P0 — Zarlent anti-circumvention risk:** Rewriting 193 descriptions could accidentally leak a buyer portal name or single-buyer rate. *Patch:* Source all rewrites strictly from existing public frontmatter/body facts and run `check-site.mjs` + `test-anti-circumvention.mjs` as a hard gate before deploy.
2. **P0 — Zarlent deploy branch trap:** `wrangler pages deploy` without `--branch=website-import` deploys only a preview. *Patch:* Hardcode `--branch=website-import` and verify live `https://zarlent.com/` title + canonical after deploy.
3. **P0 — Cloudflare Analytics limitation:** Cloudflare never receives Google search query strings. *Patch:* Support GSC `.zip`/CSV auto-ingest + optional GSC API + `dataforseo` ranked-keywords fallback, and document why Cloudflare cannot supply queries.
4. **P0 — Cost & flakiness on ChatGPT scrape:** Unbounded fan-out can burn budget or fail mid-run. *Patch:* Resumable per-query cache, hard `--budget-usd` stop, `X-Treg-Route-Max-Cost: 0.01`, and automatic 1x retry on failed ChatGPT scrapes.
5. **P1 — Noisy brand extraction:** Naive proper-noun regexes capture common words. *Patch:* Track cited domains + Markdown links/bold list headers + domain-derived brand names + configurable `--watch-brands` list, tested against real fixture answers.
6. **P1 — Multi-agent skill visibility:** Rules require Claude, Antigravity, and Codex parity. *Patch:* Install in `~/.claude/skills/search-visibility/` and mirror to `~/.gemini/config/skills/search-visibility/`.
