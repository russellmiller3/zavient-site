# Zavient: read this before any action

Generated from `docs/built-ledger.json` and the saved records. Never edit this file. Edit the ledger.
Every number below is recounted at session start.

## The owner's goals (standing; never ask for them again)

1. Not yet recorded. Write the owner's goals here, in the owner's own words.

## Already built: extend it, never rebuild it

- **SEO structure rules 1 to 11: one clean address per page, a server 301 for any ? page address, preview hosts noindexed; each rule a build-failing check (23 deliberate faults, 3 Dec 2026)**. evidence: `SEO-ARCHITECTURE.md`.
- **Human rules H1 to H8 (Russell's rule #1): every page names its searcher's question and answers it on the first screen, passes Russell's sounds-human checker, has 500+ words, a <=60-char title and 120-160 character description, clear links and alt text, a named author and date, and fits a 390 px phone; 214 tests pass, 20 break a rule on purpose (4 Dec 2026)**. evidence: `SEO-ARCHITECTURE.md`.
- **SERP-backed CTR titles and proof-led meta descriptions across all 90 indexable pages (seoTitle <=60 chars, verified stats upfront, 26 live Google SERP benchmarks saved in docs/seo-serp-audit-2026-12-04/, 4 Dec 2026)**. evidence: `SEO-ARCHITECTURE.md`.

## Built since the last ledger review (listed automatically)

- `scripts/build-ai-2026-industries.mjs`: Generates src/data/ai-2026-industries.json for all 7 executive /ai-2026/<slug>.html industry pages.
- `scripts/check-above-fold-gate.mjs`: Shared Above-the-Fold Search-Intent, ICP/JTBD/HOW, Readability, and SERP-Benchmark Gate for Zavient.
- `scripts/check-cog-load.mjs`: Shared low-cognitive-load copy review gate for Zavient pages.
- `scripts/check-deploy-clean.mjs`: Fail-closed pre-deploy guard ensuring production deploys only ship committed, pushed git state.
- `scripts/check-mobile-ux.mjs`: Mobile UX Gate for zavient.com — enforces NN/G + web.dev + Apple HIG mobile standards
- `scripts/sync-cog-load-checker.mjs`: Copies Russell's shared low-cognitive-load sentence engine (~/.claude/hooks/lib) into this repo,
- `src/lib/build-search-index.mjs`: import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
- `src/lib/funnel-guard.mjs`: Consulting-site Funnel Guard (4 Dec 2026).
- changed: feat(gates): add Above-the-Fold SERP Gate and full-site Readability Gate across all built pages
- changed: feat(customer-cube): soften Revenue Bridge & ARR Waterfall into sample-first guides and clear Readability Gate
- and 21 more: run the card script with `--all`

## Missing: the only open work

- Not yet recorded. List what is missing against the goals.

Current task (from HANDOFF.md): see the top of HANDOFF.md

Everything else, always current: every capability with what it does, its code, tests and evidence, the folders, every code file with its tests, and the branches: `TRUTH.md`, section `What Zavient can do, and where everything lives` (0 from the capability list, 3 ledger rows, 87 code files no capability names yet).

Before proposing to build anything: search this card, then `TRUTH.md`.

## Parked

Detail lives in the project's reference pages and plans.
