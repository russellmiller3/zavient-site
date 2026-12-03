// SEO structure rules (SEO-ARCHITECTURE.md, 3 Dec 2026). The built site must pass every rule, so `npm run build`
// fails on any regression. Each rule is also broken on purpose in a small throwaway site, and the test checks that
// rule's check fires: a check that cannot fail proves nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { seoProblems, RULES } from '../src/lib/seo-architecture.mjs';
import worker, { canonicalPageUrl } from '../worker/index.js';

const root = new URL('..', import.meta.url).pathname;
const SITE = 'https://zavient.com';

test('the built site passes every SEO structure rule', () => {
  const out = seoProblems(join(root, 'dist'), SITE);
  for (const [k, list] of Object.entries(out)) assert.deepEqual(list, [], `rule ${k} (${RULES[k]}) fails:\n${list.slice(0, 20).join('\n')}`);
});

// A small healthy site: three linked pages, one noindex embed, a sitemap, robots.txt and one old redirect.
const page = ({ path, title, desc = `${title} description`, links = [], h1 = 1, canonical = `${SITE}${path}`, noindex = false, extra = '' }) =>
  `<!doctype html><html><head><title>${title}</title><meta name="description" content="${desc}">` +
  (noindex ? '<meta name="robots" content="noindex, follow">' : '') +
  (canonical === null ? '' : [].concat(canonical).map((c) => `<link rel="canonical" href="${c}">`).join('')) +
  `</head><body>${'<h1>Heading</h1>'.repeat(h1)}${links.map((l) => `<a href="${l}">x</a>`).join('')}${extra}</body></html>`;

const healthy = () => ({
  'index.html': { path: '/', title: 'Home', links: ['/a.html', '/b.html', 'mailto:hello@zavient.com?subject=Hi', 'https://example.com/?q=1'] },
  'a.html': { path: '/a.html', title: 'A', links: ['/', '/b.html#top', '/assets/x.css?v=2', '/api/lead'] },
  'b.html': { path: '/b.html', title: 'B', links: ['/a.html'] },
  'tools/embed/c.html': { path: '/tools/embed/c.html', title: 'Embed', canonical: `${SITE}/a.html`, noindex: true },
  sitemap: ['/', '/a.html', '/b.html'],
  robots: `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`,
  redirects: '/old.html /a.html 301\n/insights/* / 301\n',
});

function build(spec) {
  const dir = mkdtempSync(join(tmpdir(), 'seo-rules-'));
  for (const [rel, p] of Object.entries(spec)) {
    if (!rel.endsWith('.html')) continue;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), page(p));
  }
  writeFileSync(join(dir, 'sitemap.xml'), `<urlset>${spec.sitemap.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('')}</urlset>`);
  writeFileSync(join(dir, 'robots.txt'), spec.robots);
  writeFileSync(join(dir, '_redirects'), spec.redirects);
  return dir;
}

const failing = (spec) => {
  const dir = build(spec);
  try { return Object.entries(seoProblems(dir, SITE)).filter(([, l]) => l.length).map(([k]) => Number(k)); } finally { rmSync(dir, { recursive: true }); }
};

test('the healthy throwaway site passes, so every failure below comes from the one fault added', () => {
  assert.deepEqual(failing(healthy()), []);
});

// Each fault breaks one rule. The list names the rules each fault must trip.
const faults = [
  [1, 'a link to a page with ?industry=law', (s) => s['a.html'].links.push('/b.html?industry=law'), [1]],
  [1, 'a script that writes ? into the address bar', (s) => { s['b.html'].extra = "<script>history.replaceState(null, '', location.pathname + '?x=' + v)</script>"; }, [1]],
  [2, 'a page with no canonical', (s) => { s['b.html'].canonical = null; }, [2, 3]],
  [2, 'a page with two canonicals', (s) => { s['b.html'].canonical = [`${SITE}/b.html`, `${SITE}/b.html`]; }, [2]],
  [2, 'a relative canonical', (s) => { s['b.html'].canonical = '/b.html'; }, [2, 3]],
  [2, 'an indexable page whose canonical names another page', (s) => { s['b.html'].canonical = `${SITE}/a.html`; s.sitemap = ['/', '/a.html']; }, [2]],
  [3, 'a sitemap address with no page behind it', (s) => s.sitemap.push('/gone.html'), [3]],
  [3, 'an indexable page left out of the sitemap', (s) => { s.sitemap = ['/', '/a.html']; }, [3]],
  [4, 'a noindex page in the sitemap', (s) => { s['b.html'].noindex = true; }, [4]],
  [5, 'a link to an address that 301s', (s) => s['a.html'].links.push('/old.html'), [5]],
  [5, 'a link to a wildcard-redirected address', (s) => s['a.html'].links.push('/insights/x.html'), [5]],
  [5, 'a link to http:// or www.', (s) => s['a.html'].links.push('http://www.zavient.com/b.html'), [5]],
  [5, 'a link to /index.html', (s) => s['a.html'].links.push('/index.html'), [5]],
  [6, 'a trailing-slash page address', (s) => s['a.html'].links.push('/b/'), [6]],
  [6, 'a bare page address', (s) => s['a.html'].links.push('/b'), [6]],
  [7, 'two pages with one title', (s) => { s['b.html'].title = 'A'; }, [7]],
  [7, 'two pages with one description', (s) => { s['b.html'].desc = 'A description'; }, [7]],
  [7, 'a page with no description', (s) => { s['b.html'].desc = ''; }, [7]],
  [8, 'a page with two H1s', (s) => { s['b.html'].h1 = 2; }, [8]],
  [8, 'a page with no H1', (s) => { s['b.html'].h1 = 0; }, [8]],
  [9, 'a sitemap page nothing links to', (s) => { s['index.html'].links = ['/a.html']; s['a.html'].links = ['/']; }, [9]],
  [10, 'robots.txt blocking the site', (s) => { s.robots = `User-agent: *\nDisallow: /\n\nSitemap: ${SITE}/sitemap.xml\n`; }, [10]],
  [10, 'robots.txt with no sitemap line', (s) => { s.robots = 'User-agent: *\nAllow: /\n'; }, [10]],
];

for (const [rule, what, breakIt, expect] of faults) {
  test(`rule ${rule} (${RULES[rule]}) fails on ${what}`, () => {
    const spec = healthy();
    breakIt(spec);
    assert.deepEqual(failing(spec), expect);
  });
}

test('rule 1: old ? page addresses 301 to the clean address in one hop; analytics tags and files are left alone', () => {
  const cases = {
    'https://zavient.com/?tid=EPdnd9J0Q00': 'https://zavient.com/#tid=EPdnd9J0Q00',
    'https://www.zavient.com/?tid=EPD86': 'https://zavient.com/#tid=EPD86',
    'https://zavient.com/?industry=law': 'https://zavient.com/#industry=law',
    'https://www.zavient.com/index.html?tid=1&utm_source=x': 'https://zavient.com/?utm_source=x#tid=1',
    'https://zavient.com/tools/embed/ai-roi-calculator.html?workflow=ap&volume=10': 'https://zavient.com/tools/embed/ai-roi-calculator.html#workflow=ap&volume=10',
    'https://zavient.com/about.html?utm_source=linkedin&utm_medium=social': null,
    'https://zavient.com/about.html?ref=producthunt': null,
    'https://zavient.com/assets/ask-ai-widget.js?v=5': null,
    'https://zavient.com/api/t/c/x?u=https%3A%2F%2Fzavient.com%2F': null,
    'https://zavient.com/about.html': null,
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(canonicalPageUrl(from), to, from);
});

test('rule 1: the worker answers a ? page address with a 301 before serving anything', async () => {
  const env = { ASSETS: { fetch: async () => new Response('page') } };
  const res = await worker.fetch(new Request('https://zavient.com/?tid=EPx'), env);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'https://zavient.com/#tid=EPx');
});

test('rule 11: preview and workers.dev hosts say noindex; zavient.com does not', async () => {
  const env = { ASSETS: { fetch: async () => new Response('page', { headers: { 'Content-Type': 'text/html' } }) } };
  for (const host of ['zavient-site.rmiller.workers.dev', 'abc123-zavient-site.rmiller.workers.dev', 'zavient-site.pages.dev']) {
    const res = await worker.fetch(new Request(`https://${host}/about.html`), env);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex', host);
  }
  const live = await worker.fetch(new Request('https://zavient.com/about.html'), env);
  assert.equal(live.headers.get('x-robots-tag'), null);
  assert.equal(await live.text(), 'page');
});
