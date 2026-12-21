# Zavient: project rules

## Read the Atlas card first

`ATLAS.md` is the Atlas card: the owner's goals, what is already built with its counted
results, what is missing, and the current task. It is generated. The line below pulls it into
this page; a session-start step rebuilds and prints it; a reminder repeats it before every reply.

@ATLAS.md

- Before proposing to build anything, find it on the card, then in `TRUTH.md`.
- Never edit `ATLAS.md`. Edit `docs/built-ledger.json`; `scripts/atlas.py` recounts the numbers.
- New work lists itself on the card: a new code file by its first docstring line, a finished plan
  by its title, a new tool by its description, a code change by its commit subject. Write each of
  those as the capability, in plain words.
- When finishing work, fold the automatic lines into a ledger row with its result, then run
  `python3 scripts/atlas.py --reviewed`.

## Page creation & Funnel Guard (4 Dec 2026)

- **Locked Core Positioning (20 Dec 2026 — Russell):** Every new page, rewrite, and CTA block on `zavient.com` MUST anchor on the New-Era Zavient thesis: **"AI is cheap. Wrong numbers are expensive."**
  - **Core wedge:** AI reads and drafts for pennies; deterministic Python checks every calculation and tie-out against the books (`$0.00 gap`).
  - **Primary buyers:** Private equity partners, finance chiefs/controllers, and mid-market operating leaders.
  - **Two core specialties (+ custom workflows):** (1) **Customer & Margin Cube** (`/customer-cube.html`, 9-tab live Excel in 5 days) and (2) **Moneyball Revenue Engine** (`/sales-engine.html`, weekly rep hit list + free 10-twin sample in 24h), plus custom workflows wired into client data. Keep **FinExtractBench** (`/benchmarks/finextractbench.html`, 20-model blind test) as credibility proof, not a third service card.
  - **Unified first step:** Free 30-minute diagnostic -> fixed-scope build sprint -> clean handoff you own in your cloud (zero software rent, zero vendor lock-in).
  - **Legal entity name:** Always write **`Zavient`** (never `Zavient LLC`).
- **Always use the `zavient-page` skill** (`~/.claude/skills/zavient-page/SKILL.md` / `~/.gemini/config/skills/zavient-page/SKILL.md`) before creating or rewriting any page.
- **Every page must pass the Funnel Test** (`src/lib/funnel-guard.mjs`, enforced by `scripts/check-page.mjs` and `tests/funnel-guard.test.mjs`): up-funnel authority or down-funnel conversion for paid AI work. Target Systems of Record (NetSuite, Salesforce, QuickBooks, Postgres, Snowflake) as allies; never promote turnkey SaaS substitutes or build multi-vendor pricing catalogs.
- When rewriting any legacy page listed in `LEGACY_FUNNEL_REMEDIATION`, remove its slug from that set so the build permanently locks it clean.

## AI 2026 & Press Framing Rules (Russell, 2026-12-08)

- **Lead with a Playbook of Wins + real trends** across **spend, closed vs. open models, top model vendors, work types, and departments** from 10-Ks and job ads.
- **NEVER use gotcha framing** ("lying", "costume party", "title theater"); show only gentle contrast ("some failed, some succeeded") + soft-sell consultant quotes showing why readers should hire Russell.
- **Reporter accessibility:** keep press/reporter pages at a 10th-grade reading level with inline jargon explainers on a dedicated `AI 2026` tab.

## Beacon Read-Time Tracking (2026-12-09)

- Every Zavient page loads `<script defer src="https://go.zavient.com/t/page.js"></script>` via `src/layouts/Base.astro` (Astro pages) and `worker/index.js` `HTMLRewriter` (`injectPageBeaconIfStaticHtml` for `/ai-readiness-assessment.html` and `/tools/embed/*.html`).
- Keep it intact on all pages: email clicks hand off `#_bt=<ticket>` in the URL hash (never `?` query strings, preserving SEO Rule 1 canonical URLs), strip `_bt` via `history.replaceState`, and log active reading seconds + per-viewer splits back to Beacon (`https://go.zavient.com`).
