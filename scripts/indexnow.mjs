// Tells IndexNow (Bing, Yandex, Seznam, Naver and others) which pages are new or changed after a deploy.
// Run by .github/workflows/indexnow.yml on every push to master; can also be run by hand.
//   node scripts/indexnow.mjs --new dist [--old dist-old] [--all] [--dry] [--wait] [--timeout-ms 900000]
// --old: the previous build. A URL is sent when it is new, its built HTML changed, or it was removed. Without --old, or with --all,
//        every URL in the new sitemap is sent.
// --wait: first poll the live sitemap until it matches the new build, so engines never fetch the old page.
// The key is public by design: IndexNow checks it by fetching https://zavient.com/<key>.txt.
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://zavient.com';

export const locs = (xml) => [...String(xml || '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

function urlLastmods(xml) {
  const out = new Map();
  for (const m of String(xml || '').matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g)) {
    out.set(m[1], m[2] || '');
  }
  return out;
}

/**
 * Compare live sitemap XML against the newly built sitemap XML and report exact URL and lastmod differences.
 * Used during `--wait` so deploy drift or failed Cloudflare Workers Builds are surfaced immediately in logs.
 */
export function diffSitemaps(liveXml, buildXml) {
  const liveUrls = locs(liveXml);
  const buildUrls = locs(buildXml);
  const liveSet = new Set(liveUrls);
  const buildSet = new Set(buildUrls);
  const onlyLive = liveUrls.filter((u) => !buildSet.has(u));
  const onlyBuild = buildUrls.filter((u) => !liveSet.has(u));
  const liveMods = urlLastmods(liveXml);
  const buildMods = urlLastmods(buildXml);
  const lastmodDiffs = [];
  for (const u of buildUrls) {
    if (!liveSet.has(u)) continue;
    const liveLastmod = liveMods.get(u) || '';
    const buildLastmod = buildMods.get(u) || '';
    if (liveLastmod !== buildLastmod) {
      lastmodDiffs.push({ url: u, liveLastmod, buildLastmod });
    }
  }
  return {
    exactMatch: String(liveXml || '') === String(buildXml || ''),
    liveCount: liveUrls.length,
    buildCount: buildUrls.length,
    onlyLive,
    onlyBuild,
    lastmodDiffs,
  };
}

/** Format a concise, actionable sitemap mismatch summary for CI logs and GITHUB_STEP_SUMMARY. */
export function formatSitemapDiff(diff, maxPerSide = 20) {
  const lastmodDiffs = Array.isArray(diff.lastmodDiffs) ? diff.lastmodDiffs : [];
  const lines = [
    `Live sitemap mismatch: live=${diff.liveCount} URL(s), git build=${diff.buildCount} URL(s) ` +
      `(only-live=${diff.onlyLive.length}, only-build=${diff.onlyBuild.length}, stale-lastmod=${lastmodDiffs.length}).`,
  ];
  if (diff.onlyLive.length > 0) {
    lines.push(`URLs on live site missing from this git build (${diff.onlyLive.length}):`);
    for (const u of diff.onlyLive.slice(0, maxPerSide)) lines.push(`  +live  ${u}`);
    if (diff.onlyLive.length > maxPerSide) lines.push(`  ... and ${diff.onlyLive.length - maxPerSide} more`);
  }
  if (diff.onlyBuild.length > 0) {
    lines.push(`URLs in this git build not yet on live site (${diff.onlyBuild.length}):`);
    for (const u of diff.onlyBuild.slice(0, maxPerSide)) lines.push(`  +build ${u}`);
    if (diff.onlyBuild.length > maxPerSide) lines.push(`  ... and ${diff.onlyBuild.length - maxPerSide} more`);
  }
  if (lastmodDiffs.length > 0) {
    lines.push(`URLs with stale <lastmod> on live site (${lastmodDiffs.length}):`);
    for (const d of lastmodDiffs.slice(0, maxPerSide)) {
      lines.push(`  ~lastmod ${d.url} (${d.liveLastmod || 'none'} -> ${d.buildLastmod || 'none'})`);
    }
    if (lastmodDiffs.length > maxPerSide) lines.push(`  ... and ${lastmodDiffs.length - maxPerSide} more`);
  }
  if (diff.onlyLive.length > 0 && diff.onlyBuild.length === 0) {
    lines.push(
      'HINT: Live site has extra URL(s) absent from git. If this commit did not delete those pages, ' +
        'an uncommitted/untracked local deploy likely drifted live production ahead of git.'
    );
  }
  if (diff.onlyLive.length === 0 && diff.onlyBuild.length === 0 && lastmodDiffs.length > 0) {
    lines.push(
      'HINT: Live and git URL sets match, but <lastmod> dates are stale on live — check whether Cloudflare Workers Builds failed on this commit.'
    );
  }
  return lines.join('\n');
}

async function fetchLiveSitemap() {
  try {
    const res = await fetch(`${SITE}/sitemap.xml`, { cache: 'no-store' });
    if (!res.ok) {
      return { text: '', error: `HTTP ${res.status} ${res.statusText}` };
    }
    return { text: await res.text(), error: null };
  } catch (err) {
    return { text: '', error: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const flag = (k) => args.includes(k);
  const newDir = opt('--new') ?? 'dist';
  const oldDir = opt('--old');
  const waitTimeoutMs = Number.parseInt(opt('--timeout-ms') ?? String(15 * 60 * 1000), 10);

  const keyFile = readdirSync('public').find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
  if (!keyFile) throw new Error('No IndexNow key file in public/');
  const key = keyFile.replace('.txt', '');

  const fileFor = (dir, url) => join(dir, url === `${SITE}/` ? 'index.html' : url.slice(SITE.length + 1));
  const hash = (p) => existsSync(p) ? createHash('sha256').update(readFileSync(p)).digest('hex') : null;

  const newMap = readFileSync(join(newDir, 'sitemap.xml'), 'utf8');
  let urls = locs(newMap);
  if (oldDir && !flag('--all') && existsSync(oldDir)) {
    urls = urls.filter((u) => hash(fileFor(oldDir, u)) !== hash(fileFor(newDir, u)));
    // A page cut from the site is sent too, so engines recrawl it, find the 404 and drop it (26 Nov 2026).
    const oldMap = join(oldDir, 'sitemap.xml');
    if (existsSync(oldMap)) urls.push(...locs(readFileSync(oldMap, 'utf8')).filter((u) => !newMap.includes(`<loc>${u}</loc>`)));
  }
  console.log(`${urls.length} URL(s) to submit`);
  urls.forEach((u) => console.log(`  ${u}`));
  if (!urls.length || flag('--dry')) process.exit(0);

  if (flag('--wait')) {
    const deadline = Date.now() + (Number.isFinite(waitTimeoutMs) && waitTimeoutMs > 0 ? waitTimeoutMs : 15 * 60 * 1000);
    let lastSig = '';
    for (;;) {
      const { text: live, error: fetchError } = await fetchLiveSitemap();
      const diff = diffSitemaps(live, newMap);
      if (!fetchError && diff.exactMatch) break;
      const sig = fetchError
        ? `ERR:${fetchError}`
        : `${diff.liveCount}:${diff.buildCount}:${diff.onlyLive.join(',')}|${diff.onlyBuild.join(',')}|${diff.lastmodDiffs.map((d) => `${d.url}=${d.liveLastmod}`).join(',')}`;
      if (sig !== lastSig) {
        if (fetchError) {
          console.error(`Live sitemap fetch error while waiting: ${fetchError}`);
        } else {
          console.log(formatSitemapDiff(diff));
        }
        lastSig = sig;
      }
      if (Date.now() > deadline) {
        const summary = fetchError
          ? `Live sitemap fetch failed continuously: ${fetchError}`
          : formatSitemapDiff(diff);
        if (process.env.GITHUB_STEP_SUMMARY) {
          try {
            appendFileSync(
              process.env.GITHUB_STEP_SUMMARY,
              `\n## IndexNow wait timed out\n\n\`\`\`\n${summary}\n\`\`\`\n`
            );
          } catch (summaryErr) {
            console.error(`Could not write GITHUB_STEP_SUMMARY: ${summaryErr instanceof Error ? summaryErr.message : String(summaryErr)}`);
          }
        }
        throw new Error(`Live sitemap never matched this build; not submitting.\n${summary}`);
      }
      await new Promise((r) => setTimeout(r, 20000));
    }
  }

  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'zavient.com', key, keyLocation: `${SITE}/${key}.txt`, urlList: urls }),
  });
  console.log(`IndexNow answered ${res.status} ${res.statusText}`);
  if (res.status >= 300) { console.log(await res.text()); process.exit(1); }
}

if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  await main();
}
