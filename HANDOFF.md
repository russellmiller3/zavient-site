# Zavient Handoff — Customer Cube Pages & Above-the-Fold Standard (2026-12-18)

## What Changed & Why
- Rewrote all three Customer Cube pages to lead **above the `800px` fold** with explicit **ICP** (fractional CFO & advisory firms), **JTBD / Offer Goal** (white-label 5-day 9-tab Excel Customer Cubes), and **HOW** (deterministic Python runs every calculation so zero AI model errors touch the books):
  - `src/pages/customer-cube.astro` -> `dist/customer-cube.html` (56-char title, 3-bullet Who/What/How hero, 3-stat strip, 2-button CTA row above the fold, 3 interactive role tabs, ApexCare Cloud worked sample, 4-step deterministic Python pipeline, 4 collapsible FAQ drawers).
  - `src/pages/revenue-bridge.astro` -> `dist/revenue-bridge.html` (50-char sample-first guide title, Who/What/How hero leading with the free 9-tab Excel sample + optional 5-day Zavient build above the fold).
  - `src/pages/arr-waterfall.astro` -> `dist/arr-waterfall.html` (49-char sample-first guide title, Who/What/How hero leading with the free 9-tab Excel sample + optional 5-day Zavient build above the fold).
- Added sanitized downloadable workbook `public/samples/Zavient-Sample-Customer-Cube-Databook.xlsx` (`466,617` bytes, 0 confidential client/partner strings).
- Linked `/customer-cube.html` from `src/pages/benchmarks/finextractbench.astro` so no sitemap page is orphaned, and updated `scripts/check-readability.mjs`.
- Added automated regression guard `tests/customer-cube-pages.test.mjs` enforcing zero leaks, non-truncated source labels (`<= 28` chars), and above-the-fold ICP + JTBD + deterministic Python HOW copy on all three pages.
- Saved the global **ICP + JTBD + HOW Above-the-Fold** rule to `zeon-memory.md`, `~/.claude/CLAUDE.md`, `zavient-page/SKILL.md`, and `zarlent-page/SKILL.md`.

## Verification Commands & Proof
- Build & page audit: `npx astro build && node scripts/check-page.mjs --indexed` -> **PASS (0 failures)**
- Test suite: `node --test tests/customer-cube-pages.test.mjs tests/seo-architecture.test.mjs tests/content-quality.test.mjs tests/funnel-guard.test.mjs tests/no-own-price.test.mjs tests/site.test.mjs` -> **84/84 PASS, 0 FAIL (`1,599 ms`)**
- Live Chrome preview (`1280x800`, `http://127.0.0.1:4329`):
  - `/customer-cube.html` — HTTP `200`, `0` console errors, CTA buttons at `y = 678px` (`< 800px` fold).
  - `/revenue-bridge.html` — HTTP `200`, `0` console errors, CTA buttons at `y = 695px` (`< 800px` fold).
  - `/arr-waterfall.html` — HTTP `200`, `0` console errors, CTA buttons at `y = 695px` (`< 800px` fold).

## Next Steps (Waiting on Russell's Go-Ahead)
1. Publish the 3 Customer Cube pages live to `zavient.com` and run `page-indexer` once approved.
2. Sweep the remaining `zavient.com` and `zarlent.com` pages to enforce the same ICP + JTBD + HOW above-the-fold standard.

## Gotchas & Limits
- Do not touch `scripts/cog-load-baseline.json` or `src/content/ai-work/*.json` (owned by sibling session in progress).
- All internal Zavient links must end in `.html` (`astro.config.mjs` `build: { format: 'file' }`).
- Keep `.bluf li` left padding intact (`padding-top`/`padding-bottom` only, never shorthand `padding: 6px 0`) so square bullets never overlap text.
