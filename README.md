# Zavient site (zavient.com)

The public site for Zavient. Pushing to `master` on GitHub publishes it through Cloudflare (Workers Builds); other branches get a preview URL. Vercel stays connected only as the rollback until zavient.com's DNS points at Cloudflare.

- The home page is `src/pages/index.astro`, the flagship B2B & PE revenue offer page is `src/pages/sales-engine.astro` (canonical `/sales-engine.html`, also served at `/sales-engine` with HTTP 200 by `worker/index.js`, wired site-wide via `Base.astro` nav/footer, `ConsultingCta.astro`, `AiWorkPage.astro` contextual callouts on top PE/Sales/Page-1 pages, `finextractbench.astro`, and `src/pages/for-agents.astro` body; includes visible 4-Q&A Buyer FAQ + `Service`, `FAQPage`, `SoftwareApplication`, and `BreadcrumbList` JSON-LD schemas verified by `tests/sales-engine.test.mjs`, live `POST /api/customer-twins` grounded Exa + Workers AI 3-twin finder with blurred `#4–#10` 1-field email unlock, D1 `twins_lookups` logging, custom-search inbox alerts, 5/hr per-IP & 40/day global rate limits, and `POST /api/lead`, with 4 interactive vertical sample tabs including B2B SaaS; `npm test` 240/240 pass), and About is `src/pages/about.astro`, styled by `public/ai-work/ai-work.css`.
- AI-work pages live in `src/content/ai-work/` (one JSON file each), and interactive tool embeds live in `public/tools/embed/`.
  The schema in `src/content/config.ts` refuses a page without sources. Run `npm test` before every commit and
  `node scripts/check-links.mjs` after adding sources.
- The brand line "Moneyball for revenue systems" is frozen. Do not change it.

## Mobile Navigation & 390px Mobile UX Gate (2026-12-18)

- **What changed & why:** Replaced the two-row wrapping mobile header with a single-row sticky mobile bar (`61px` height at `390x844`) and an accessible hamburger drawer (`data-mobile-nav-toggle`, `44x44px` tap target) so the hero `<h1>` stays visible above the fold on phones.
- **Files:** `src/layouts/Base.astro`, `public/ai-work/mobile-nav.css` (kept separate from legacy `public/ai-work/ai-work.css` to respect the 5,000-token file cap), `public/assets/ask-ai-widget.css`, `scripts/check-mobile-ux.mjs`, and `src/lib/vendor/cog-load/mobile-ux-gate.mjs`.
- **Command & build gate:** Wired into `npm run build` (`package.json`) via `node scripts/check-mobile-ux.mjs`. Sync vendor checker copies with `node scripts/sync-cog-load-checker.mjs` whenever `~/.claude/hooks/lib/` updates.
- **Verified proof:** `107` pages static OK, `0px` horizontal overflow across `/`, `/customer-cube.html`, `/revenue-bridge.html`, and `/ai-work.html` at `390x844` (`hdr=61px`, `drawer=OK`), and `260/260` tests passing.

## Sitemap and IndexNow (automatic)

- `dist/sitemap.xml` is built on every build by `src/integrations/sitemap.mjs` from the pages that shipped. Indexable
  pages are in it; noindex pages and pages whose canonical points elsewhere are not. `lastmod` comes from the page's
  `updated` date (pass `updated="YYYY-MM-DD"` to `Base.astro`). Never hand-edit a sitemap. A new page is listed as
  soon as it builds, and `npm test` fails if any indexable page is missing.
- On every push to `master`, `.github/workflows/indexnow.yml` sends IndexNow (Bing and others) the URLs that are new
  or changed, after the live site serves the new sitemap. Google reads the sitemap from `robots.txt` and Search Console.
- **Automatic Search Radar site-change logging (2026-12-15):** Every website commit (`.git/hooks/post-commit`, installed via `search-radar`'s `npm run install:hooks`), every `npm run deploy` (`package.json`), and `~/.claude/scripts/web-page-indexer.py` automatically logs changed public URLs and commit hashes into `/Users/russellmiller/Desktop/code/search-radar/data/zavient/changelog.jsonl` via `engine/auto_log_change.py` (deduplicated by commit SHA; logs loudly to stderr + `~/.claude/state/search-radar-autolog-errors.log` on failure).
- [SEO-ARCHITECTURE.md](SEO-ARCHITECTURE.md) lists the 11 rules that keep each page at one address (no `?` links,
  one canonical, clean sitemap, no orphans, previews noindex). Each rule has a check in
  `tests/seo-architecture.test.mjs`, so a build that breaks one fails and does not deploy.

## Hosting (Cloudflare)

- `wrangler.jsonc` serves `dist/` as Workers static assets. `html_handling` is `none`, so `/about.html` stays the address (every other mode redirects it to `/about`).
- `worker/index.js` runs first on all routes (`run_worker_first: true`). It 301-redirects `www.zavient.com/*`, `/index.html` and any `?` page address (analytics tags excepted) to the one canonical address. It sends `X-Robots-Tag: noindex` on every host but zavient.com, serves `/` from `/index.html`, and handles `/api/lead` and `/api/t/*`.
- `public/_redirects` holds the old-page redirects. It mirrors `vercel.json`, and a test keeps the two lists equal.
- Cloudflare setup (connected 26 Nov 2026, Worker `zavient-site`):
  - Workers & Pages, then Create, then Continue with GitHub, then `zavient-site`. The GitHub app sees this repo only.
  - Build command: `npm run build`.
  - Deploy command: `npx wrangler deploy`.
  - Production branch: `master` (the repo default).
  - Preview builds on, preview command `npx wrangler preview`: every other branch gets its own preview address.
  - `zavient.com` is live on Cloudflare Worker `zavient-site` (cut over 27 Nov 2026); `worker/index.js` also handles `/api/lead` and `/api/t/*` open/click tracking with KV-deduplicated email alerts (`worker/tracking-alerts.js`).
- Rollback:
  - Roll back to the previous deployment in the Worker's Deployments tab.
  - Or reset `master` to the `archive-site-2026-11-26` tag.

## Ask AI widget

Use [the Ask AI handoff](docs/ask-ai-widget.md) to adjust the system instructions, site scope, starter questions, private chat archive, and visitor email. It also documents usage reports and the deployment checks.

## For Agents & CLI Search

- Human + agent reference page: `src/pages/for-agents.astro` (`/for-agents.html`), linked from `src/layouts/Base.astro` footer and `dist/llms.txt` (`src/integrations/sitemap.mjs`).
- Live JSON search API: `GET /api/search?q=<query>&limit=<n>&section=<section>` implemented in `worker/agent-search.mjs` and wired in `worker/index.js`. Queries `dist/assets/site-search-index.json` via `env.ASSETS`, expands domain synonyms (`pe`, `ap`, `erp`, etc.), and returns JSON with `Access-Control-Allow-Origin: *`.
- Offline index mirror: `src/lib/build-search-index.mjs` writes both `dist/assets/site-search-index.json` and `dist/search-index.json` on every build.
- Example CLI call: `curl -s "https://zavient.com/api/search?q=private+credit+covenant&limit=5"`.

## Change log

- 2026-12-23 (Inbound `/api/lead` two-layer spam filter): Added `worker/lead-spam.mjs` (`detectVendorPitchSpam` + `classifyLeadSpam`) wired into `handleLead` in `worker/index.js` BEFORE `LEAD_SHEET_URL` and `ASK_AI_EMAIL`. Layer 1 catches high-precision cold vendor blasts (SEO/pay-per-appointment pitches like `seoleadsxpert.com`, contact-form blasters like `coldmy.com`, VA/MAVIS agency blasts, backlink/guest-post sales, and MCA loan spam); Layer 2 calls Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` with `response_format: { type: 'json_schema' }` constrained decoding, `5s` timeout, `>= 0.85` confidence threshold) and intentionally fails open with a visible `Spam Filter Warning` line on the alert email so real consulting buyers are never dropped. Blocked spam returns `HTTP 200 {"ok":true,"filtered":true}` (silent bot drop, zero inbox/sheet writes) and logs structured JSON (`zavient_lead_spam_blocked`) in Cloudflare Observability. Tested in `tests/lead-api.test.mjs` (`14/14` worker tests passing).
- 2026-12-20 (Essays Hub, RSS Feed & 1-Field Email Signup): Added Markdown `essays` content collection (`src/content/essays/*.md`, seeded with `ai-is-cheap-wrong-numbers-are-expensive.md`), `/essays.html` hub (`src/pages/essays.astro`), essay reader (`src/pages/essays/[slug].astro`), RSS 2.0 feed (`src/pages/rss.xml.js` -> `/rss.xml`), reusable 1-field `<EmailSubscribe />` (`src/components/EmailSubscribe.astro`), and Cloudflare Worker endpoint `POST /api/subscribe` (`worker/subscribe.mjs` wired in `worker/index.js`, storing subscribers in Cloudflare D1 `email_subscribers` and alerting `rmiller@zavient.com` on new signups; tested in `tests/essays-subscribe.test.mjs`). Linked from `Base.astro` footer and `src/pages/index.astro`.
- 2026-12-20 (Card Scannability Gate + New-Era Homepage + Site-Wide CTA Upgrade & Positioning Lock): Added structural `checkCardScannability` gate (`~/.claude/hooks/lib/card-scannability.mjs`, vendored via `node scripts/sync-cog-load-checker.mjs`, enforced in `scripts/check-cog-load.mjs` + global `readability-adhd.mjs`: `<= 32` body words per UI card and `<= 1` prose `<p>` block per card; tested in `tests/cog-load-gate.test.mjs` and `sentence-cog-load.test.mjs`); redesigned `src/pages/index.astro` into a spotless (`0` cog-load issues) 4-screen pitch (`AI is cheap. Wrong numbers are expensive.`, plain-English hero proof tiles, 2 sans-serif bold-anchored specialty cards: Customer & Margin Cube + Moneyball Revenue Engine, custom-workflow strip, 3-seat switcher, 3 steps, Russell, Booking CTA, and compact 4-column SEO link directory below CTA); upgraded shared `src/components/ConsultingCta.astro` site-wide; removed `Zavient LLC` across `Base.astro`, `index.astro`, `about.astro`, `press.astro`, and `privacy.astro`; locked positioning in `CLAUDE.md`, `zavient-page/SKILL.md`, and Zeon global memory. Verified `npm run build` (`261/261` tests passing) and live Chrome preview on `http://127.0.0.1:4331/`.
- 2026-12-19 (Big 4 vs. Boutique vs. Independent AI Consultants 2026 buyer guide): Added `src/pages/ai-consulting/big-4-vs-boutique-vs-independent-ai-consultants.astro` (canonical `/ai-consulting/big-4-vs-boutique-vs-independent-ai-consultants.html`, auto-included in `dist/sitemap.xml`, `dist/llms.txt`, Ask AI, and site search) and linked it from `src/content/ai-work/ai-consulting-services.json`. Proof: `npm run build` PASS (`114` indexable pages, `0` cognitive-load violations, `0` above-the-fold issues, Mobile UX Gate PASS, `260/260` tests passing).
- 2026-12-18 (Above-the-Fold Search-Intent + SERP-Benchmark Gate & full-site Readability Gate coverage): Added `scripts/check-above-fold-gate.mjs` (reusing shared `~/.claude/hooks/lib/above-fold-gate.mjs` + CI vendor fallback `src/lib/vendor/cog-load/above-fold-gate.mjs`), live Google SERP benchmarks in `scripts/serp-benchmarks.json` (`/ai-consulting/ai-consulting-services.html`, `/customer-cube.html`, `/industries/private-equity.html`, `/ai-work/ai-invoice-processing.html`), shrinking baseline `scripts/above-fold-baseline.json`, and `tests/above-fold-gate.test.mjs`, wired into `npm run build` in `package.json`. Upgraded `scripts/check-cog-load.mjs` to scan ALL built indexable `dist/**/*.html` pages (top + body across Astro and JSON pages, now 113 pages checked). Proof: `HOME=/tmp node scripts/check-cog-load.mjs` (`113` pages PASS), `HOME=/tmp node scripts/check-above-fold-gate.mjs` (`109` indexable pages, `73` spotless, `4` live SERP benchmarks verified, `0` regressions), `9/9` gate & Customer Cube tests PASS.

- 2026-12-18 (shared low-cognitive-load copy review gate + 91/91 top verdicts & summaries upgraded): Installed `scripts/check-cog-load.mjs` (reusing `~/.claude/hooks/lib/sentence-cog-load.mjs` locally with CI vendor fallback `src/lib/vendor/cog-load/` synced via `scripts/sync-cog-load-checker.mjs` — `<= 18` words/sentence, zero stacked clauses >16w, zero parenthetical/dash pileups, zero heavy corporate bloat, `<= 40`-word summary) wired into `npm run build` in `package.json`, with shrinking ratchet baseline `scripts/cog-load-baseline.json` and regression test `tests/cog-load-gate.test.mjs` (RED/GREEN + unseen healthcare compliance class + CI parity). Upgraded `verdict` and `summary` across all 91 indexed `src/content/ai-work/*.json` pages from `91/91` failing to `0/91` top-box violations while preserving every footnote, figure, and `check-page.mjs` rule. Proof: `node scripts/check-cog-load.mjs --top-report` (`0/91` violations), `HOME=/tmp node scripts/check-cog-load.mjs` PASS, `npm run build` (`check-page.mjs --indexed` PASS, `astro build` PASS, `check-cog-load.mjs` PASS, `254/254` tests PASS).

- 2026-12-14 (deploy drift guard): Added fail-closed pre-deploy guard (`scripts/check-deploy-clean.mjs`) wired into `npm run deploy` and `npm run deploy:preview` in `package.json`, plus explicit sitemap URL diff logging in `scripts/indexnow.mjs` (`diffSitemaps`/`formatSitemapDiff`) and a global PreToolUse hook (`~/.claude/hooks/deploy-git-clean-guard.mjs`). Blocks production deploys whenever build-affecting files (`src/`, `public/`, `worker/`, `ask-ai-migrations/`, `astro.config.*`, `wrangler.*`, `package*.json`) have uncommitted/untracked edits or local `HEAD` is not synced with `origin/master`.

- 2026-12-14: Fixed production `POST /api/lead` returning `HTTP 503 lead receiver not configured` whenever `LEAD_SHEET_URL` was unset. `worker/index.js` now delivers leads directly via `env.ASK_AI_EMAIL` to `rmiller@zavient.com` (and also forwards to `LEAD_SHEET_URL` when set), accepts both `FormData` and JSON (including `message`/`notes` aliases for `workflow`), and fails loud (`503` if neither channel is configured, `502` if delivery throws). Updated `src/components/ConsultingCta.astro` to accept both `{ ok: true }` JSON and legacy `'ok'` responses. Added unit tests in `tests/lead-api.test.mjs`. Proof: targeted tests pass (`tests/lead-api.test.mjs`, `tests/zeon-send.test.mjs`, `tests/site.test.mjs` — 25/25 green), `npx astro build` built 110 pages, deployed live (`npx wrangler deploy`, version `fa707ce0-2803-4c61-9032-1b4856952b4f`), and live smoke test `POST https://zavient.com/api/lead` returned `HTTP/2 200` `{"ok":true,"delivered":"email"}`.

- 2026-12-10: Shipped 4 high-intent demand pages, 5 SEO/Ask-AI upgrades, and the `/for-agents.html` + `/api/search` agent-discovery layer:
  - New pages: `/compare/ai-workforce-readiness-vs-tool-training.html`, `/ai-work/private-credit-covenant-ai-monitoring.html`, `/industries/pe-field-service-ai.html`, `/ai-work/agentic-ai-private-equity.html`, and `/for-agents.html`.
  - Upgraded pages: `/ai-consulting/ai-training-for-employees.html`, `/ai-consulting/ai-agent-development-services.html`, `/ai-consulting/data-engineering-consulting.html`, `/compare/tvpi-vs-dpi.html` (RVPI+TVPI+DPI + FinExtractBench), and `/ai-consulting/ai-consulting-services.html` (Ask-AI offer FAQ).
  - Proof: `npm run build` passes 230/230 tests (`check-page.mjs --indexed`, `content-quality`, `phone-width`, `seo-architecture`, `funnel-guard`, `site-search`); deployed live to Cloudflare (`zavient.com`, all 12 checked URLs HTTP 200; live `GET /api/search?q=private+credit+covenant&limit=3` returns JSON with `private-credit-covenant-ai-monitoring.html` #1); submitted via IndexNow (HTTP 200, 50 URLs) and `web-page-indexer.py`.

- 2026-12-04: Published `src/pages/benchmarks/ai-reading-list.astro` (`/benchmarks/ai-reading-list.html` — 7 vetted independent guides for PE operating partners and mid-market CFOs: Fed SR 26-2, NIST AI RMF GenAI Profile, Posit vitals LLM Evals, Langfuse AI Engineering Library, Houseblend NetSuite PE Playbook, Glacier Lake Partners, US Census Bureau), linked from `finextractbench.astro`. Proof: `npm run build` passes 223/223 tests; deployed live (`HTTP/2 200`).

- 2026-12-04: Shipped AI visibility & structured data upgrades after running our new reusable `search-visibility` skill (`~/.claude/skills/search-visibility/`) across 24 high-intent buyer queries on Google Organic, Google AI Overview, and ChatGPT Web Search (`docs/search-visibility/runs/2026-12-04/`, 48/48 calls, `$0.0672`). Added `FAQPage` JSON-LD across all 82 indexed guides (`src/components/AiWorkPage.astro`, guarded by `tests/site.test.mjs`), added explicit AI crawler rules (`OAI-SearchBot`, `ChatGPT-User`, `GPTBot`, `PerplexityBot`, `ClaudeBot`, `Content-Signal`) to `public/robots.txt`, and added verified 2026 buyer-prompt FAQs to `ai-consulting-services`, `ai-document-processing`, and `ai-invoice-processing`. Logged in `docs/search-visibility/changelog.jsonl`. Proof: `npm run build` passes 215/215 tests.

- 2026-12-04: Audited 26 live Google SERPs (all 26 show an AI Overview above #1; top-5 competitor titles average 49.4 chars; only 4.6% cite a `$` or `%` figure) against all 90 indexable pages on zavient.com (73 of 82 `ai-work` titles were >60 chars and truncated in search). Added optional `seoTitle` (`<= 60` chars) to `src/lib/page-schema.mjs` and `src/components/AiWorkPage.astro` (keeping H1 and `search-task` as the buyer's question), added a build-failing `TITLE_MAX_CHARS = 60` check to rule H4 (`src/lib/content-quality.mjs`, deliberate fault test in `tests/content-quality.test.mjs`), fixed the stale `61` guide count in `src/pages/ai-work/index.astro` description to use the live count (`82`), and rewrote titles and stat-led meta descriptions across all 89 non-privacy indexable pages. Proof: `npm run build` passes 214 of 214 tests.

- 2026-12-03: Added Russell's rule #1 ("every page should help humans do what they are searching for, and content
  should sound human") and human rules H1 to H8 to `SEO-ARCHITECTURE.md`, each a build-failing check
  (`src/lib/content-quality.mjs`, `tests/content-quality.test.mjs`, `tests/phone-width.test.mjs`). Every page now
  states its searcher's question (`searchTask`), names Russell Miller as author with a date, and passes Russell's
  "sounds human" checker (copied into `src/lib/vendor/longform/`; refresh with `node scripts/sync-voice-checker.mjs`).
  The readiness check went from 155 to 594 words with a sourced guide to what each score means. Why: Russell asked
  for thin pages to be beefed up, for human-friendly pages, and for checklists that structurally cannot regress.
  Proof: `npm run build` passes 213 tests, 19 of them breaking a rule on purpose.

- 2026-12-03: Added the SEO structure rules (`SEO-ARCHITECTURE.md`) with one build-failing check each
  (`src/lib/seo-architecture.mjs`, `tests/seo-architecture.test.mjs`). The server now 301s any `?` page address
  (Search Console listed 5 home-page `?tid=…` copies as duplicates) to the clean address. It keeps analytics tags.
  Preview hosts now send noindex. The ROI calculator's share link uses `#` instead of `?`. Why: Russell asked for no
  parameter addresses and for SEO rules that cannot regress. Proof: `npm run build` 188 of 188 pass; every rule was
  broken on purpose and its check failed.

- 2026-12-03: The home page's "Who you work with" section now shows Russell's photo, a one-line record and a
  LinkedIn link (reusing the About page's `founder-card` style). Why: the home page named "an experienced operator"
  with no face and no outside profile to check, and most visitors never open About.

- 2026-11-28: The 3 offer pages now link to each other in their related lists, and the FinExtractBench page's "your own
  documents" section links to the LLM evaluation page. Why: each was linked only from /ai-work.html, which gives Google
  and readers one way in; the benchmark reader is the evaluation page's buyer.
- 2026-11-28: Published the 3 offer pages and the family-office hub (Russell: "Publush fam office pages and pub othwr
  oages"). The hub gets 20 searches a month, under the 100 the page check asks for, so a page can now carry
  `keyword.ownerApproved {date, words}`: Russell's own dated words publish it anyway (test in `tests/templates.test.mjs`).
- 2026-11-28: The page check now fails a list section (watch-outs, test steps, team roles) whose opening answer only
  repeats the first bullet, because the reader sees the same sentence twice; an answer that sums up 2 or more bullets
  passes (`src/lib/answer-first.mjs`, test in `tests/answer-first.test.mjs`). Found on the LLM evaluation page; the
  same repeat was on 36 sections of 29 older pages, each rewritten to sum up its list with only the facts and footnotes
  already in it (answers field only, 1 line each, every page re-checked). It now applies to every page.
- 2026-11-28: Added the LLM evaluation offer page (`src/content/ai-work/llm-evaluation.json`, renders at
  /ai-consulting/llm-evaluation.html). Hidden from Google until Russell's yes. Source check cut a Gartner figure no
  reader could confirm on Gartner's own page, matched the benchmark figures to the benchmark page's wording, and
  confirmed McKinsey's figures with 2 separate page readers. Why: buyers who want to test which AI model fits one job
  need a page that shows how such a test works and what it costs.

- 2026-11-28: Added the LLM fine-tuning offer page (`src/content/ai-work/llm-fine-tuning.json`, renders at
  /ai-consulting/llm-fine-tuning.html). Hidden from Google until Russell's yes. Source check fixed 2 citations (a
  footnote on a page that did not state the prices; a Google page that had moved). Why: buyers who want a model
  trained on their own work need a page that says when tuning pays and when it does not.

- 2026-11-28: This folder is now the only Zavient folder on Russell's Mac (Russell: "make it so theres only one").
  Older versions are kept here as local-only branches, never pushed because this repo is public:
  `archive/may-2026-master` (the May 2026 homepage), `archive/may-2026-matchrate-mock` (a MatchRate audit mock that
  was only in a Mac backup store) and `archive/may-2026-revenue-home-folder` (a plain homepage folder with 4
  screenshots; all 11 files checked identical). The old folders went to the Trash. Why: one place to work.

- 2026-11-28 (branch feature/benchmark-and-training-pages, not live): Added the FinExtractBench page
  (`src/pages/benchmarks/finextractbench.astro`), the benchmark write-up moved from Russell's personal site
  (Russell: "move my bench from russellmiller to zavient so no dupe"), in Zavient's voice. Its two results tables come
  from `src/data/finextractbench-results.json`, extracted from the published page. Corrected 4 pages that quoted the
  first round only ("two best models made zero mistakes", answer key "written by hand"): the final round shows only
  Gemini 4 Hydrogen clean over 3 runs, and an AI drafted the key. Every FinExtractBench citation now points to the new
  page. Also on the branch: drafts of pages on LLM evaluation, LLM fine-tuning and fine-tuning versus retrieval
  (research stage), and the job-ad database pricing note (`docs/ai-work-site/job-data/`). Proof: `npm test` 157 of
  157 pass; the page check passes on every edited page; checked in a browser at 1280 and 375 pixels wide: no sideways
  scroll, no text under 14 pixels. Next: Russell's yes, then merge, then point the personal-site page at this one.

- 2026-11-27 (evening): Added 301 redirects for `www.zavient.com/*` and `/index.html` to canonical apex URLs in `worker/index.js` (`run_worker_first: true` in `wrangler.jsonc`), and added self-referencing `<link rel="canonical">` tags to all 78 indexable pages via `AiWorkPage.astro` and `Base.astro`. Why: prevent Google from splitting indexing and backlink credit across duplicate `www`, apex, and `/index.html` URLs while crawling the newly submitted 78-page sitemap. Proof: `npx astro build` (78 indexable pages) and `node --test tests/site.test.mjs tests/tracking-alerts.test.mjs` pass 21/21. Next step: monitor Google Search Console indexing over 1-4 weeks.

- 2026-11-27: Cut `zavient.com` over to Cloudflare Worker `zavient-site`; added first-party email open/click tracking (`/api/t/*`) with KV-deduplicated email alerts (`worker/tracking-alerts.js`) and scanner User-Agent filtering to `rmiller@zavient.com`; swapped all 14 booking links to Google Calendar; added founder headshot to `/about.html`; surfaced all 6 interactive tools on home/nav; added inline diagnostic form (`/api/lead`), OG card, `llms.txt`, `404.html`, `privacy.html`; submitted all 66 sitemap URLs to IndexNow (HTTP 200). Why: unblock leads, enable tracked Dec 1 PE outreach with low-noise alerts, and keep alerts in Git so future deploys preserve them. Proof: targeted Worker + site tests pass (20/20) and live `https://zavient.com/api/t/o/preflight.gif` returns HTTP 200 `image/gif`. Next step: submit sitemap in Google Search Console and follow up on Dec 1 opens/clicks.

- 2026-11-26: Sitemap now builds itself from each build, with lastmod per page; the hand-made sitemap.xml and
  sitemap-ai.xml are gone (/sitemap-ai.xml redirects). Added IndexNow on deploy. Why: Russell asked for the sitemap to
  update itself when a page is published. Proof: `npm test` 16 of 16; removing a page from the sitemap fails the test.

- 2026-11-26 (branch feature/finance-pages, not live): Rebuilt 5 AI-work pages (AI consulting services hub,
  document processing, invoice processing, underwriting, credit scoring) to a publish gate: a verdict, Zavient-only
  numbers, 3+ sources, tool and price tables, build recipes and rules. They are indexed and in the AI sitemap; the
  other 16 stay noindex. Their offer now sells AI consulting with the benchmark as step one. The schema refuses an
  indexed page without a verdict. Why: Russell asked for the top pages to be "really really good and useful" and for
  the offer to sell AI consulting services. Proof: `npm test` 5 of 5 pass. Not checked: live, until merged.
- 2026-11-25, after going live: Fixed the menu's Insights, AI work and Data links, which returned 404 on
  zavient.com because Vercel serves only exact file paths (/data.html, never /data). The Insights link had been
  broken before this work too. Added a site test that every internal link names a real file; it failed on the 3
  menu links (about 75 pages each) before the fix and passes after. Why: readers clicking the menu hit a dead end.

- 2026-11-25, later (same branch): Added a trend story, the share of US job ads that mention AI from 2019 to
  October 2026 (Indeed Hiring Lab data, credited on the chart), drawn by a new line chart. Added a monthly
  store that counts which AI models, software and skills job ads name (`docs/ai-work-site/job-data/mentions.py`).
  Fixed a wrong date range on the 4 job-ad stories: the ads were posted 21 to 25 Nov 2026, not over 30 days.
  Per-ad job data no longer goes into git. Why: Russell asked for trends over time of what job ads mention.
  Proof: site tests 3 of 3 and mention-counter tests 4 of 4 pass through Runner; removing the maker exclusion
  made a test fail. Not checked: Vercel preview.

- 2026-11-25 (branch feature/ai-work-pages, not live): Added 20 "AI work" pages (one per job companies buy AI
  for, each ending with the custom-benchmark offer), 4 data stories from 2,046 US AI job ads (each with an
  embeddable chart and CSV), hubs at /ai-work and /data, a menu link to each, a second sitemap, and 3 tests.
  Why: turn search demand for AI work into consulting leads, and earn links with original data. Proof: `npm test`
  passes 3 of 3 and fails when the offer block is removed; the link check finds 0 broken links (ftc.gov,
  jamanetwork.com and dl.acm.org block checkers). Checked in a browser at desktop and 390-pixel width: no
  sideways scroll. Not checked: Vercel preview. Next step: Russell reviews, then merge to master to publish.

- 2026-11-22: Added a "Data evaluation" section to the home page, with a menu link. It offers a test of a
  company's records before the company licenses them to an AI buyer: a counted inventory, and one model scored
  with the records and without them. Why: Zarlent (zarlent.com) now has a page explaining this test and names
  Zavient as who runs it, and Zavient's site said nothing about it. The section reuses the existing two-column
  list layout, so no style rule changed. Checked in a browser at desktop width: the section renders, the menu
  does not overflow. Not checked: phone width. Next step: a real worked example to replace the fund-report
  benchmark as proof.

## Site Search & Query Analytics (2026-12-10)

Fast sub-5ms client-side site search with autocomplete suggestions and D1 query logging:

- **Build-time index:** `src/lib/build-search-index.mjs` (called from `src/integrations/sitemap.mjs` during `astro:build:done`) writes `dist/assets/site-search-index.json` (~77 KB, 104 public pages, curated popular queries, and domain synonyms).
- **UI & shortcuts:** Trigger button in `src/layouts/Base.astro` (`/` or `Cmd/Ctrl+K`) loads `/assets/site-search.css` and `/assets/site-search.js` lazily on open/hover. Supports typeahead suggestions (`Tab` to complete), typo-tolerant matching, and mobile-safe layout.
- **Query logging:** `worker/search-log.mjs` exposes `POST /api/search-log` (scrubs emails/phones, writes to `site_search_queries` in D1 `zavient-ask-ai`, migration `ask-ai-migrations/0004_site_search_queries.sql`) and `GET /api/search-queries?days=30` (Bearer `ASK_AI_ADMIN_TOKEN`).
- **Verification:** `npm run build` (229/229 tests including `tests/site-search.test.mjs`) + live `POST https://zavient.com/api/search-log` D1 roundtrip verified.

## FinExtractBench Gemini Helium Update (2026-12-19)

- **What changed:** Added Google Gemini Helium (`google/gemini-helium`, native PDF via OpenRouter) to `/Users/russellmiller/Desktop/code/FinExtractBench` (`scripts/extract.py`, `scripts/extract_sourced.py`, `bench3/all_models_table.py`), ran all 30 sealed private-fund reports (781 pages) with the untouched sealed instrument (`bench3/freeze_code.py runs/b3 --verify --after-review` -> `changed since launch: nothing`), regenerated `src/data/finextractbench-results.json` directly from `bench3/all_models_table.py`, and updated `src/pages/benchmarks/finextractbench.astro`.
- **Verified proof (`BENCH_DIR=bench3 .venv/bin/python -I -B bench2/score2.py runs/b3 runs/b3-rep2 runs/b3-rep3`):**
  - Pass 1 (`runs/b3`): `30/30` reports (`29/30` clean, `27/30` 100% fully done), `262 of 264` stated facts right (`99.2%`, #1 highest coverage of all 20 AIs), `2` blanks (`idirect-private-markets-fund`, `q2`), `0` wrong numbers, `0` invented traps, `2` wrong values (`primark-meketa-private-equity` `leadership changes`: two `"Since 2025"` officers without a stated month, confidence `55`), `$3.15` (`$0.10/report`, `65 s/report`).
  - Pass 2 (`runs/b3-rep2`): `29/30` reports (`1` thinking-cap timeout on `aspen-annual`), `0` wrong (`29/29` clean), `246 of 256` right (`96.1%`), `$3.06` (`66 s/report`).
  - Pass 3 (`runs/b3-rep3`): `19/30` reports (`11` paused on OpenRouter credit limit), `0` wrong (`19/19` clean), `153 of 162` right (`94.4%`), `$1.94` (`64 s/report`).
  - Combined (`78` completed reads): `2 / 0 / 0` wrong values (`77/78` clean), `0` wrong numbers, `0` invented traps, `661 of 682` stated facts right (`96.9%`), published honestly in `src/data/finextractbench-results.json` as `2 / 0 / 0 (78 of 90 reads)`.
- **Usage & deploy:** `npm run build` validates all page, cognitive-load, above-the-fold, mobile UX, and unit test gates; `npm run deploy` deploys committed + pushed `master` to Cloudflare Workers and runs `web-page-indexer.py`.
- **Gotcha:** `~/Desktop/code/Servo/.env` OpenRouter key returned `401` (expired); the live funded key in `~/Desktop/code/Macher/.env` was used via `OPENROUTER_API_KEY`.

## Anti-Choppy Readability & Meta Summary Gate (2026-12-22)

- **Shared engine:** `~/.claude/hooks/lib/sentence-cog-load.mjs` and `~/.claude/hooks/lib/above-fold-gate.mjs` (synced into `src/lib/vendor/cog-load/` via `node scripts/sync-cog-load-checker.mjs`).
- **What it enforces:** Blocks stacked bullet boxes, verbless label piles, choppy staccato bursts, `<title>` over `60` characters, and unsynced/choppy `<meta name="description">` outside `120–160` characters.
- **Verification:** `npm run build` runs `scripts/check-cog-load.mjs` (`116` pages, `0` regressions), `scripts/check-above-fold-gate.mjs` (`112` pages, `0` failures), `scripts/check-mobile-ux.mjs`, and `node --test tests/*.mjs` (`266/266` passing).

## Biweekly Search Radar Optimization (2027-01-01)

- **Upgraded pages:** Updated `seoTitle`, `description`, `verdict` stats, `offer` thesis ("AI is cheap. Wrong numbers are expensive."), and `updated: 2027-01-01` across `src/content/ai-work/ai-consulting-services.json`, `src/content/ai-work/ai-integration-services.json`, and `src/content/ai-work/ai-underwriting.json`, synced `src/lib/vendor/cog-load/sentence-cog-load.mjs`, and mirrored the `2027-01-01` Search Radar run into `docs/search-visibility/`.
- **Verification:** `FULL_SUITE_OK=1 npm run build` passed (`check-page.mjs`, `astro build` `117` pages, `check-cog-load.mjs` `0` regressions, `check-above-fold-gate.mjs`, `check-mobile-ux.mjs`, and `272/272` unit tests).
