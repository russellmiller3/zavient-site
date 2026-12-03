# SEO architecture rules for zavient.com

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
