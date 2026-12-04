# SEO architecture rules for zavient.com

## Rule #1: every page helps a person do what they searched for

Russell's words (3 Dec 2026): "every page should help humans do what they are searching for, and content should
sound human." And (4 Dec 2026): "Purpose of site is to get me AI work. So every page should pass that test. Either
it's down or up funnel, but it shouldn't promote competitors." Every other rule here serves these two. Google ranks
pages that answer the searcher, and a reader who gets real operator insight (not an unpaid SaaS shopping catalog) is
the reader who books a call.

- **Funnel Guard (`src/lib/funnel-guard.mjs`, `tests/funnel-guard.test.mjs`):** blocks any new, clean, or v2 page from
  recommending turnkey SaaS substitutes in its verdict/summary, linking out to substitute `/pricing` or `/demo` pages
  inside tables/resources, or building 3+ row "quote/demo only" vendor catalogs. Systems of Record clients already own
  (NetSuite, Salesforce, QuickBooks, Postgres, Snowflake, Microsoft 365) remain allies and down-funnel entry points.
  Legacy v1 pages written before 4 Dec 2026 sit on a shrinking remediation set (`LEGACY_FUNNEL_REMEDIATION`) and emit
  warnings until rewritten with the `zavient-page` skill.

**Why this exists:** Google indexes a site well when each page has exactly one address. On 3 Dec 2026, Search
Console showed 13 zavient.com addresses as not indexed. Five were the home page with a `?tid=…` tag added.
Google treated each one as a second copy of the home page. These rules keep every page at one clean address.
A check in the test suite enforces each rule.

**How it is enforced:** `npm run build` runs every test after building. The site deploys only from a passing
build, so a broken rule stops the deploy. A test breaks each rule once on purpose in a small throwaway site and
checks that its check fails. So every check below is known to bite.

- Checker: `src/lib/seo-architecture.mjs` (`seoProblems` reads the built `dist/` folder).
- Tests: `tests/seo-architecture.test.mjs` (the real site, plus 23 deliberate faults and 3 server tests).
- Server rules: `worker/index.js` (`canonicalPageUrl` and the preview-host noindex header).

## The rules

| # | Rule | Enforced by |
|---|------|-------------|
| 1 | No internal link carries a `?` query string. Page state (filters, tool inputs) goes after `#`, which Google ignores. | Link scan of every built page, plus a scan for scripts that write `?` into the address bar. |
| 1b | An old `?` page address (like `/?tid=x` or `/?industry=law`) answers with a 301 to the clean address. The values move after `#`, so the free tools still load them. | `canonicalPageUrl` in `worker/index.js`, tested with real addresses from Search Console. |
| 2 | Each page has exactly one canonical tag. It is absolute (`https://zavient.com/…`) and names the page's own address. | Canonical scan. Noindex embeds may point at their parent tool page. |
| 3 | Every sitemap address is a built page whose canonical is that address. Every indexable page is in the sitemap. | Sitemap cross-check against `dist/`. |
| 4 | No noindex page is in the sitemap. | Sitemap cross-check. |
| 5 | No internal link or sitemap entry points at an address that redirects: `_redirects` sources, `/index.html`, `http://` or `www.`. | Link and sitemap scan against `dist/_redirects`. |
| 6 | Every page address is `/` or ends in `.html`. No `/page/` or bare `/page` twin. | Link and sitemap scan. The site builds with `format: 'file'`. |
| 7 | Every indexable page has its own title and its own description. | Duplicate scan over indexable pages. |
| 8 | Every indexable page has exactly one H1. | H1 count, scripts and templates excluded. |
| 9 | No orphan pages. Every sitemap page has at least one link in from another page. | Inbound-link count. |
| 10 | `robots.txt` allows crawling and names `https://zavient.com/sitemap.xml`. | `robots.txt` parse. |
| 11 | Only zavient.com is indexed. Preview and `*.workers.dev` hosts send `X-Robots-Tag: noindex`. | Server header, tested on 3 preview hostnames. |

## Human rules H1 to H8 (rule #1, made checkable)

These apply to every indexable page: every built page without a `noindex` tag. A page that breaks one fails
`npm run build`, so it never deploys. Each rule is broken once on purpose in a throwaway page, and the test checks
that its check fires.

- Checker: `src/lib/content-quality.mjs` (`contentProblems` reads `dist/`). Every threshold is a named constant at
  the top of that file, so the Zarlent site can copy the file and change only those lines.
- Tests: `tests/content-quality.test.mjs` (the real site, a healthy throwaway page, 17 deliberate faults, and the
  allowances) and `tests/phone-width.test.mjs` (H8).

| # | Rule | Enforced by |
|---|------|-------------|
| H1 | The page names the question its reader searched for, and its first screen answers it. | A `search-task` meta tag that ends in `?` (from the page's `searchTask` field; AI-work guides use their title). A "Bottom line" (`.bluf`) or `.dek` block must start within the first 250 body words (`FIRST_SCREEN_WORDS`). |
| H2 | The page sounds human. | Russell's "sounds human" checker from the `longform-article` skill runs on Zavient's own words. Any kill-list hit fails (`MAX_VOICE_ERRORS = 0`). Quotations, cited source titles and footnote markers are skipped, because those are other people's words. |
| H3 | The page has real substance. | At least 500 words of body text (`MIN_BODY_WORDS`), not counting the menu, footer or scripts. Only the privacy notice is exempt (`THIN_PAGE_EXEMPT`): padding a legal notice would not help anyone. |
| H4 | The search-result snippet is complete. | The `<title>` is at most 60 characters (`TITLE_MAX_CHARS`, set via optional `seoTitle` when the H1 question is longer) and the meta description is 120 to 160 characters. Shorter wastes the snippet; longer gets cut off in Google. |
| H5 | Every link says where it goes. | No empty links, and no link whose whole text is "click here", "here", "read more", "learn more" and the like (`BANNED_LINK_TEXT`). |
| H6 | Every image is described. | Every `<img>` has alt text, or is marked decorative with `alt=""` plus `role="presentation"`, `role="none"` or `aria-hidden="true"`. |
| H7 | A named person stands behind the page, with a date. | `<meta name="author" content="Russell Miller">`, an `article:modified_time` date, and a visible byline (any element with class `byline`) that names Russell Miller (`AUTHOR_NAME`). A page with no byline fails. |
| H8 | The page reads on a phone. | Headless Chrome loads each page on a 390 px wide screen. The page must not scroll sideways. A box that scrolls on purpose, such as a wide table in a wrapper, is allowed. |

**Russell's name on guide pages.** On 26 Nov 2026 Russell ruled that only the About page talks about him. H7 now
names him as each page's author. So the site test allows his name in exactly three places: the byline, the author
meta tag and the structured-data author. Anywhere else on a guide page still fails. To go back to "By Zavient",
change `AUTHOR_NAME` and the bylines; the H7 check follows.

**Words the voice checker bans that are correct on one page** (`VOICE_ALLOWED`, each with its reason):

- "synergies" and "synergy" on the post-merger guide: the M&A term for the gains a deal is priced on.
- "synergies" on the guides hub (`ai-work.html`): it names that guide.
- "best-in-class" on the invoice guide: APQC's name for its top benchmark tier, used as the label of that data.

**The voice checker lives in two places.** The master copy is in Russell's `longform-article` skill
(`~/.claude/skills/longform-article`). Cloudflare's build machine cannot see that folder, so
`src/lib/vendor/longform/` holds a copy. After the skill changes, run `node scripts/sync-voice-checker.mjs`. A test
fails on Russell's Mac when the copy differs from the skill.

**H8 runs on Russell's Mac only.** It needs Chrome and `~/.claude/scripts/web-phone-width.mjs`. Cloudflare has
neither, so the test skips there. Every local `npm run build` runs it before a push.

**What these rules fixed on 3 Dec 2026** (measured on the 91 built pages):

| Page | Before | After |
|------|--------|-------|
| `ai-readiness-assessment.html` | 155 words: a quiz with no explanation | 594 words: what each score means, where companies your size stand (Census, ISACA), the five areas and why each counts, and what to do at each stage, all footnoted |
| `privacy.html` | 396 words | 399 words, exempt as a legal notice |
| Every other indexable page | 644 words or more | unchanged |

- H1: 90 pages had no `search-task` tag. All now carry one; 8 standalone pages got a question written for them.
- H2: 7 AI tells on 4 guides were rewritten in plain words. The kill list itself had a false positive ("to
  summarize" used as a verb); that was fixed in the skill.
- H4: 7 descriptions were outside 120 to 160 characters and were rewritten from what each page already says.
- **SERP CTR optimization, 4 Dec 2026:** Live Google SERPs for 26 target phrases showed 26/26 have an AI Overview above organic #1, top-5 competitors average 49.4-char titles (only 7% over 60 chars), and only 4.6% (6/130) include a concrete `$` or `%` stat in their snippet — whereas 73 of 82 Zavient `ai-work` titles exceeded 60 chars and got truncated. Added `seoTitle` (`<= 60` chars) to `pageSchema` and `AiWorkPage.astro`, added `TITLE_MAX_CHARS = 60` to rule H4 (with a deliberate fault test in `tests/content-quality.test.mjs`), fixed the stale hardcoded `61` guide count in `src/pages/ai-work/index.astro`, and rewrote `<title>` and proof-led `<meta name="description">` across all 89 non-privacy indexable pages (90 total). Raw SERP snapshots live in `docs/seo-serp-audit-2026-12-04/raw/`.
- H7: every page said "By Zavient" or had no author. All now name Russell Miller, with a date.
- H5, H6 and H8: no faults found.

## What is allowed

- **Analytics tags.** Addresses that carry only `utm_*`, `ref`, `source`, `gclid`, `fbclid` or `msclkid` load
  without a redirect, so Plausible still credits the visit. The canonical tag names the clean address.
- **File version tags.** Stylesheets and scripts may carry `?v=5` to refresh browser caches. They are files,
  not pages.
- **Form endpoints.** `/api/…` addresses are server endpoints, not pages.
- **Other sites.** Links to other sites may carry any query string.

## Adding a page

1. Run `node scripts/new-page.mjs`. It gives the page its canonical, title and description.
2. Link it from at least one hub or related page, or rule 9 fails.
3. Run `npm run build`. A failing rule names the page and the fix.

## Search Console

- **Property:** the Domain property `zavient.com`, in Google account `rmiller@zavient.com` (`/u/0/`). It is the
  only zavient.com property. Checked 3 Dec 2026.
- **Before the fix, 3 Dec 2026** (Google's last update 29 Nov 2026): 93 indexed, 13 not indexed.
  - 6 duplicates: 5 home-page `?tid=…` addresses and `www.zavient.com/`. Fixed by rule 1b and the www 301.
  - 2 redirects: `http://` and `http://www.`. These are correct.
  - 1 noindex: the cost-estimator embed. This is correct.
  - 1 not found: `/insights`. It now 301s to `/`.
  - 3 crawled but not indexed: `press.html`, `ai-rules/ai-model-risk-management.html` and
    `ai-consulting/ai-consulting-small-business.html`. Google's 26 Nov crawl of the last page found no canonical
    tag; canonicals were added 27 Nov.
- **Live inspection, 3 Dec 2026:** 81 of the 90 sitemap pages were in the indexed list. URL inspection showed 5 of
  the other 9 already on Google. That left 4 truly not on Google: small-business consulting, model-risk, AI legal
  research ("discovered, not indexed") and AI for legal teams ("unknown to Google").
- **Actions, 3 Dec 2026:** sitemap resubmitted (Success, 90 pages). Indexing requested for those 4 pages plus the
  home page (changed that day). 12 old addresses (`/insights/…`, `/ai-offer.html`) are still indexed. They now
  301, so Google drops them on its own.
