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

- **Always use the `zavient-page` skill** (`~/.claude/skills/zavient-page/SKILL.md` / `~/.gemini/config/skills/zavient-page/SKILL.md`) before creating or rewriting any page.
- **Every page must pass the Funnel Test** (`src/lib/funnel-guard.mjs`, enforced by `scripts/check-page.mjs` and `tests/funnel-guard.test.mjs`): up-funnel authority or down-funnel conversion for paid AI work. Target Systems of Record (NetSuite, Salesforce, QuickBooks, Postgres, Snowflake) as allies; never promote turnkey SaaS substitutes or build multi-vendor pricing catalogs.
- When rewriting any legacy page listed in `LEGACY_FUNNEL_REMEDIATION`, remove its slug from that set so the build permanently locks it clean.
