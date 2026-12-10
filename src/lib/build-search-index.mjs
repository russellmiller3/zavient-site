import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const ENTITIES = {
  amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ',
  ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', middot: '·',
};

const decode = (s) => String(s || '').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, k) => {
  if (k[0] !== '#') return Object.hasOwn(ENTITIES, k) ? ENTITIES[k] : all;
  const n = k[1].toLowerCase() === 'x' ? Number.parseInt(k.slice(2), 16) : Number.parseInt(k.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

const clean = (s) => decode(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

async function htmlFiles(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await htmlFiles(p));
    else if (e.isFile() && e.name.endsWith('.html')) out.push(p);
  }
  return out.sort();
}

function sectionFor(path) {
  if (path === '/' || path === '/about.html' || path === '/press.html' || path === '/privacy.html') return 'Core';
  if (path.startsWith('/ai-2026')) return 'AI 2026';
  if (path === '/ai-index.html' || path.startsWith('/benchmarks/')) return 'Research';
  if (path.startsWith('/tools/') || path === '/ai-readiness-assessment.html') return 'Free Tools';
  if (path.startsWith('/stack/')) return 'Your Stack';
  if (path.startsWith('/for/')) return 'By Role';
  if (path.startsWith('/industries/')) return 'Industries';
  if (path.startsWith('/compare/')) return 'Compare';
  if (path.startsWith('/ai-work')) return 'Tasks';
  if (path.startsWith('/ai-consulting/')) return 'Consulting';
  return 'Guides';
}

export const ZAVIENT_POPULAR = [
  'NetSuite AI workflows',
  'AP invoice exceptions',
  'FinExtractBench accuracy',
  'AI readiness assessment',
  'private credit covenant monitoring',
  'AI for family offices',
  'AI for accounting firms',
  'Salesforce AI integration',
  'AI 2026 trends',
  'build vs buy AI cost',
];

export const ZAVIENT_SYNONYMS = {
  ap: ['accounts payable', 'invoice', 'invoices'],
  ar: ['accounts receivable', 'collections', 'billing'],
  pe: ['private equity', 'portfolio', 'fund'],
  fo: ['family office', 'wealth'],
  erp: ['netsuite', 'quickbooks', 'xero', 'accounting'],
  crm: ['salesforce', 'hubspot', 'sales'],
  cfo: ['finance', 'controller', 'accounting'],
  gc: ['general counsel', 'legal', 'contract'],
  roi: ['payback', 'cost', 'pricing', 'budget'],
  rag: ['document', 'search', 'knowledge', 'extraction'],
  pdf: ['finextractbench', 'document', 'extraction', 'fund'],
  cpa: ['accounting', 'tax', 'audit'],
};

export async function buildSiteSearchIndex(distDir, site = 'https://zavient.com') {
  const origin = site.replace(/\/$/, '');
  const docs = [];

  for (const file of await htmlFiles(distDir)) {
    const rel = relative(distDir, file).split(sep).join('/');
    if (rel === '404.html' || rel.startsWith('tools/embed/') || rel.startsWith('_')) continue;
    const html = await readFile(file, 'utf8');
    if (/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html)) continue;
    const path = rel === 'index.html' ? '/' : `/${rel}`;
    const canon = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1];
    if (canon && canon !== `${origin}${path}`) continue;

    const rawTitle = clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const title = rawTitle.replace(/\s*\|\s*Zavient\s*$/i, '').trim() || path;
    const h1 = clean(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
    const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=(?:"([^"]*)"|'([^']*)')/i)
      || html.match(/<meta[^>]+content=(?:"([^"]*)"|'([^']*)')[^>]+name=["']description["']/i);
    const desc = clean(descMatch?.[1] ?? descMatch?.[2] ?? '').slice(0, 200);
    const taskMatch = html.match(/<meta[^>]+name=["']search-task["'][^>]+content=(?:"([^"]*)"|'([^']*)')/i);
    const searchTask = clean(taskMatch?.[1] ?? taskMatch?.[2] ?? '');

    const body = (html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
      || html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1]
      || '')
      .replace(/<(script|style|nav|footer|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

    const headingSet = new Set();
    if (searchTask) headingSet.add(searchTask);
    for (const [, inner] of body.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)) {
      const h = clean(inner);
      if (h.length >= 4 && h.length <= 90 && !/^on this page$|^related|^sources$|^frequently asked/i.test(h)) {
        headingSet.add(h);
        if (headingSet.size >= 8) break;
      }
    }

    const doc = {
      u: path,
      t: title,
      s: sectionFor(path),
      d: desc,
    };
    if (h1 && h1.toLowerCase() !== title.toLowerCase()) doc.h = h1.slice(0, 120);
    if (headingSet.size) doc.k = [...headingSet];
    docs.push(doc);
  }

  const outDir = join(distDir, 'assets');
  await mkdir(outDir, { recursive: true });
  const payload = {
    version: 1,
    site: 'zavient',
    popular: ZAVIENT_POPULAR,
    synonyms: ZAVIENT_SYNONYMS,
    docs,
  };
  const json = JSON.stringify(payload);
  await writeFile(join(outDir, 'site-search-index.json'), json);
  await writeFile(join(distDir, 'search-index.json'), json);
  return { pages: docs.length };
}
