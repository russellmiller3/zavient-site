// Checks a built site folder against the SEO structure rules in SEO-ARCHITECTURE.md (3 Dec 2026).
// seoProblems(distDir, site) returns { rule number: [problem, ...] }; an empty list means the rule passes.
// tests/seo-architecture.test.mjs runs it on dist/ (so `npm run build` fails on any problem) and on one
// broken copy per rule, which proves each check can fail.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : []);

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((v) => v !== undefined);
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const metas = (html) => [...html.matchAll(/<meta\b[^>]*>/gi)].map(([t]) => t);
const noindex = (html) => metas(html).some((t) => /^robots$/i.test(attr(t, 'name') || '') && /noindex/i.test(attr(t, 'content') || ''));

// The site's own pages: everything Astro built except the 404 page, keyed by its public address.
export function readSite(distDir, site) {
  const pages = new Map();
  for (const f of htmlFiles(distDir)) {
    const rel = relative(distDir, f).split(sep).join('/');
    if (rel === '404.html') continue;
    const url = rel === 'index.html' ? `${site}/` : `${site}/${rel}`;
    const html = readFileSync(f, 'utf8');
    const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<template\b[\s\S]*?<\/template>/gi, '');
    pages.set(url, {
      rel,
      html,
      noindex: noindex(html),
      canonicals: [...html.matchAll(/<link\b[^>]*>/gi)].map(([t]) => t).filter((t) => /^canonical$/i.test(attr(t, 'rel') || '')).map((t) => attr(t, 'href')),
      title: decode(html.match(/<title>([^<]*)<\/title>/i)?.[1] || ''),
      description: decode(metas(html).filter((t) => /^description$/i.test(attr(t, 'name') || '')).map((t) => attr(t, 'content'))[0] || ''),
      h1: (body.match(/<h1[\s>]/gi) || []).length,
      links: [...body.matchAll(/<(?:a|area)\b[^>]*>/gi)].map(([t]) => attr(t, 'href')).filter(Boolean)
        .concat([...body.matchAll(/<form\b[^>]*>/gi)].map(([t]) => attr(t, 'action')).filter(Boolean)),
    });
  }
  const read = (name) => (existsSync(join(distDir, name)) ? readFileSync(join(distDir, name), 'utf8') : '');
  const sitemap = [...read('sitemap.xml').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(([, u]) => u);
  const redirects = read('_redirects').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/)[0]);
  return { pages, sitemap, redirects, robots: read('robots.txt') };
}

// An address on this site, from a link written on page `from`: absolute, root-relative or relative.
// Returns null for mailto:, other hosts and in-page '#' jumps.
function ownUrl(href, from, site) {
  const raw = decode(href);
  if (/^(?:mailto|tel|javascript|data):/i.test(raw) || raw.startsWith('#')) return null;
  let u;
  try { u = new URL(raw, from); } catch { return null; }
  const host = new URL(site).hostname;
  if (u.hostname !== host && u.hostname !== `www.${host}`) return null;
  return u;
}

const redirectMatches = (path, sources) => sources.some((s) => (s.endsWith('/*') ? path.startsWith(s.slice(0, -1)) || path === s.slice(0, -2) : path === s));
// Page address shape for this site (build.format 'file'): '/' or a path ending in .html. A trailing-slash or
// bare address has no file behind it, so it either 404s or redirects.
const pageShaped = (path) => path === '/' || path.endsWith('.html');
// Files and the server's form endpoints (/api/...) are not pages, so the page-address rules skip them.
const isAsset = (path) => path.startsWith('/api/') || (/\.[a-z0-9]+$/i.test(path) && !path.endsWith('.html'));

export const RULES = {
  1: 'No internal link carries a query string',
  2: 'One canonical per page, absolute and self-referencing',
  3: 'Every sitemap address is a built page that names itself canonical',
  4: 'No noindex page in the sitemap',
  5: 'No redirecting address linked internally or listed in the sitemap',
  6: "Every page address is '/' or ends in .html (no trailing-slash or bare twins)",
  7: 'Every indexable page has its own title and description',
  8: 'Every indexable page has exactly one H1',
  9: 'No orphan pages: every sitemap page has at least one link in',
  10: 'robots.txt allows crawling and names the sitemap',
};

export function seoProblems(distDir, site = 'https://zavient.com') {
  const { pages, sitemap, redirects, robots } = readSite(distDir, site);
  const out = Object.fromEntries(Object.keys(RULES).map((k) => [k, []]));
  const inbound = new Map();
  const host = new URL(site).hostname;

  for (const [url, p] of pages) {
    for (const href of p.links) {
      const u = ownUrl(href, url, site);
      if (!u) continue;
      if (u.search && !isAsset(u.pathname)) out[1].push(`${p.rel}: links to ${href}`);
      if (u.hostname !== host || u.protocol !== 'https:') out[5].push(`${p.rel}: links to ${href} (redirects to https://${host})`);
      if (u.pathname === '/index.html' || redirectMatches(u.pathname, redirects)) out[5].push(`${p.rel}: links to ${href}, which redirects`);
      if (!isAsset(u.pathname) && !pageShaped(u.pathname)) out[6].push(`${p.rel}: links to ${href}; page addresses are '/' or end in .html`);
      const target = `${site}${u.pathname}`;
      if (target !== url) inbound.set(target, (inbound.get(target) || 0) + 1);
    }
    // Scripts that write '?' into a page address (a share link, a filter) make crawlable duplicates; use '#'.
    if (/location\.(?:pathname|href|origin)[^;\n]{0,80}['"`]\?/.test(p.html) || /history\.(?:push|replace)State\([^)]*['"`][^'"`]*\?/.test(p.html)) {
      out[1].push(`${p.rel}: a script builds a page address with '?' (carry state after '#')`);
    }
    if (p.canonicals.length !== 1) out[2].push(`${p.rel}: ${p.canonicals.length} canonical tags`);
    else if (!/^https:\/\//.test(p.canonicals[0])) out[2].push(`${p.rel}: canonical ${p.canonicals[0]} is not absolute`);
    else if (!p.noindex && p.canonicals[0] !== url) out[2].push(`${p.rel}: canonical ${p.canonicals[0]} is not its own address ${url}`);
  }

  const listed = new Set(sitemap);
  for (const loc of sitemap) {
    const p = pages.get(loc);
    const path = loc.startsWith(site) ? loc.slice(site.length) : loc;
    if (!p) { out[3].push(`sitemap lists ${loc}, which is not a built page`); continue; }
    if (p.canonicals[0] !== loc) out[3].push(`sitemap lists ${loc}, whose canonical is ${p.canonicals[0] || 'missing'}`);
    if (p.noindex) out[4].push(`sitemap lists noindex page ${loc}`);
    if (redirectMatches(path, redirects) || path === '/index.html') out[5].push(`sitemap lists ${loc}, which redirects`);
    if (!pageShaped(path)) out[6].push(`sitemap lists ${loc}; page addresses are '/' or end in .html`);
    if (!(inbound.get(loc) > 0)) out[9].push(`${loc} is in the sitemap but no page links to it`);
  }
  for (const [url, p] of pages) if (!p.noindex && !listed.has(url) && p.canonicals[0] === url) out[3].push(`${url} is indexable but missing from the sitemap`);

  const seen = { title: new Map(), description: new Map() };
  for (const [, p] of pages) {
    if (p.noindex) continue;
    for (const k of ['title', 'description']) {
      if (!p[k]) { out[7].push(`${p.rel}: no ${k}`); continue; }
      if (seen[k].has(p[k])) out[7].push(`${p.rel}: same ${k} as ${seen[k].get(p[k])}: "${p[k]}"`);
      else seen[k].set(p[k], p.rel);
    }
    if (p.h1 !== 1) out[8].push(`${p.rel}: ${p.h1} H1 headings`);
  }

  const star = robots.split(/\n(?=\s*user-agent:)/i).find((g) => /user-agent:\s*\*/i.test(g)) || '';
  if (!star) out[10].push('robots.txt has no "User-agent: *" group');
  if (/^\s*disallow:\s*\/\s*$/im.test(star)) out[10].push('robots.txt blocks the whole site');
  if (!new RegExp(`^Sitemap:\\s*${site.replace(/[.]/g, '\\.')}/sitemap\\.xml\\s*$`, 'im').test(robots)) out[10].push(`robots.txt does not name ${site}/sitemap.xml`);
  return out;
}
