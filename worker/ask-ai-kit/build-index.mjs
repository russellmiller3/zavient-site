import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { INDEX_PATH, INDEX_VERSION, terms } from './search.mjs';

const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', times: '×', middot: '·' };
const decode = (text) => text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, key) => {
  if (key[0] !== '#') return Object.hasOwn(entities, key) ? entities[key] : all;
  const value = key[1].toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
  return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : all;
});
const normalize = (text) => decode(text).replace(/\s+/g, ' ').trim();

async function htmlFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await htmlFiles(path));
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(path);
  }
  return files.sort();
}

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
    .map(([, name, double, single, bare]) => [name.toLowerCase(), double ?? single ?? bare]));
}

function pageMetadata(html, fallback, origin) {
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => attributes(tag));
  if (meta.some(({ name, content }) => name?.toLowerCase() === 'robots' && /\bnoindex\b/i.test(content || ''))) return null;
  const link = [...html.matchAll(/<link\b[^>]*>/gi)].map(([tag]) => attributes(tag)).find(({ rel }) => rel === 'canonical');
  const canonical = link?.href ? new URL(decode(link.href), origin) : new URL(fallback, origin);
  if (canonical.origin !== origin || canonical.pathname !== fallback) return null;
  const title = normalize(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || fallback);
  const description = normalize(meta.find(({ name }) => name === 'description')?.content || '');
  return { title, description };
}

function extractSections(html, title, description) {
  const body = (html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(section|aside|p)\b[^>]*\bdata-ask-ai-skip(?=[\s=>])[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style|svg|template|noscript|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const clean = (markup) => normalize(markup.replace(/<\/?(?:td|th)\b[^>]*>/gi, ' | ')
    .replace(/<br\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\|\s*\|/g, '|'));
  const sections = [];
  let heading = title;
  let tableHeader = '';
  let blocks = description ? [description] : [];

  function finish() {
    if (blocks.length) sections.push({ heading, blocks });
    blocks = [];
  }
  const blockPattern = /<(h[1-6]|p|li|tr|dt|dd|summary|pre|figcaption|label)\b[^>]*>([\s\S]*?)<\/\1\s*>|<\/?table\b[^>]*>/gi;
  for (const [, kind, inner] of body.matchAll(blockPattern)) {
    if (!kind) { tableHeader = ''; continue; }
    const text = clean(inner).replace(/^\|\s*|\s*\|$/g, '');
    if (!text) continue;
    if (kind[0] === 'h') {
      if (kind !== 'h1') {
        finish();
        blocks.push(text);
      }
      heading = text;
    } else if (kind === 'tr') {
      if (/<th\b/i.test(inner) && !/<td\b/i.test(inner)) { tableHeader = text; continue; }
      blocks.push(tableHeader && text !== tableHeader ? tableHeader + ' → ' + text : text);
    } else {
      blocks.push(text);
    }
  }
  finish();
  return sections;
}

export async function buildIndex(directory, site) {
  const origin = new URL(site).origin;
  const pages = [];
  const chunks = [];
  const postings = Object.create(null);
  let totalLength = 0;
  for (const file of await htmlFiles(directory)) {
    const rel = relative(directory, file).split(sep).join('/');
    if (/^(?:assets\/|404\.html$|google[\da-f]+\.html$)/i.test(rel)) continue;
    const path = '/' + rel.replace(/(^|\/)index\.html$/, '$1');
    const html = await readFile(file, 'utf8');
    const meta = pageMetadata(html, path, origin);
    if (!meta) continue;
    const sections = extractSections(html, meta.title, meta.description);
    if (!sections.length) continue;
    const pageId = pages.push([path, meta.title]) - 1;
    for (const { heading, blocks } of sections) {
      const pieces = blocks.flatMap((block) => block.match(/.{1,1000}(?:\s|$)|.{1,1000}/g) || []);
      let excerpt = '';
      const indexChunk = () => {
        const frequency = new Map();
        for (const term of terms(excerpt)) frequency.set(term, (frequency.get(term) || 0) + 1);
        const length = [...frequency.values()].reduce((sum, count) => sum + count, 0);
        if (!length) return;
        for (const term of new Set(terms(meta.title + ' ' + heading + ' ' + path))) {
          frequency.set(term, (frequency.get(term) || 0) + 2);
        }
        const id = chunks.push([pageId, heading, excerpt, length]) - 1;
        totalLength += length;
        for (const [term, count] of frequency) (postings[term] ||= []).push(id, count);
      };
      for (const piece of pieces) {
        const part = piece.trim();
        if (excerpt && excerpt.length + part.length > 1150) {
          indexChunk();
          excerpt = '';
        }
        excerpt += (excerpt ? '\n' : '') + part;
      }
      if (excerpt) indexChunk();
    }
  }
  if (!pages.length || !chunks.length) throw new Error('Ask AI could not index any published pages');
  await writeFile(join(directory, INDEX_PATH.slice(1)), JSON.stringify({
    version: INDEX_VERSION, origin, pages, chunks, postings, meanLength: totalLength / chunks.length,
  }));
  return { pages: pages.length, chunks: chunks.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stats = await buildIndex(process.argv[2], process.argv[3]);
  console.log('Ask AI: indexed ' + stats.pages + ' public pages in ' + stats.chunks + ' excerpts');
}
