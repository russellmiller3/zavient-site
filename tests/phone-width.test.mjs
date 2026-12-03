// Rule H8 (SEO-ARCHITECTURE.md, 3 Dec 2026): every indexable page fits a 390 px phone screen with no sideways scroll.
// Most visitors read on a phone, and Google ranks the phone version of each page. The check drives the Chrome already
// on Russell's Mac through ~/.claude/scripts/web-phone-width.mjs. Cloudflare's build machine has neither, so there it
// skips, and the check runs on every local build before a push.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';

const TOOL = join(homedir(), '.claude/scripts/web-phone-width.mjs');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = (!existsSync(TOOL) || !existsSync(CHROME)) && 'no Chrome or phone-width tool on this machine (Cloudflare build)';
const dist = new URL('../dist', import.meta.url).pathname;
const indexable = (rel) => !/name="robots" content="noindex/.test(readFileSync(join(dist, rel), 'utf8'));

test('every indexable page fits a 390 px phone', { skip, timeout: 180000 }, async () => {
  const { phoneWidthProblems, htmlPages } = await import(TOOL);
  const pages = htmlPages(dist).filter(indexable);
  assert.ok(pages.length > 50, `only ${pages.length} indexable pages found in dist`);
  assert.deepEqual(await phoneWidthProblems(dist, { pages }), []);
});

test('the phone check fails a page with a 600 px box, and allows a wide table inside a scrolling wrapper', { skip, timeout: 60000 }, async () => {
  const { phoneWidthProblems } = await import(TOOL);
  const dir = mkdtempSync(join(tmpdir(), 'phone-width-'));
  const head = '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>';
  try {
    writeFileSync(join(dir, 'fits.html'), `${head}<p>Short text that wraps.</p><div style="overflow-x:auto"><table style="width:900px"><tr><td>wide table</td></tr></table></div></body></html>`);
    writeFileSync(join(dir, 'too-wide.html'), `${head}<div class="hero" style="width:600px">fixed-width hero</div></body></html>`);
    const problems = await phoneWidthProblems(dir);
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], /^too-wide\.html: \d+px wide on a 390px phone.*div\.hero/);
  } finally { rmSync(dir, { recursive: true }); }
});
