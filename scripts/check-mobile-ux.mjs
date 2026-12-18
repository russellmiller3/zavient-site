#!/usr/bin/env node
/**
 * Mobile UX Gate for zavient.com — enforces NN/G + web.dev + Apple HIG mobile standards
 * across every built page (HTML contract + real 390x844 Chromium pixel & drawer E2E).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.argv[2] || join(ROOT, 'dist');
const SHARED = join(homedir(), '.claude', 'hooks', 'lib', 'mobile-ux-gate.mjs');
const VENDOR = join(ROOT, 'src', 'lib', 'vendor', 'cog-load', 'mobile-ux-gate.mjs');
const gatePath = existsSync(SHARED) ? SHARED : VENDOR;
const { auditMobileHtmlStructure, auditMobileDistLive } = await import(pathToFileURL(gatePath).href);

const SAMPLE_ROUTES = ['/', '/customer-cube.html', '/revenue-bridge.html', '/ai-work.html'];

function collectHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (['demos', 'samples', 'tools'].includes(name)) continue;
      collectHtml(p, out);
    } else if (name.endsWith('.html') && !['404.html', 'ai-readiness-assessment.html'].includes(name)) {
      out.push(p);
    }
  }
  return out;
}

const files = collectHtml(DIST);
const staticErrors = [];
for (const f of files) {
  const rel = f.slice(DIST.length + 1);
  const res = auditMobileHtmlStructure(readFileSync(f, 'utf8'), rel);
  if (!res.ok) staticErrors.push(...res.errors);
}

const live = await auditMobileDistLive(DIST, SAMPLE_ROUTES.filter((r) => {
  const target = r === '/' ? join(DIST, 'index.html') : join(DIST, r.slice(1));
  return existsSync(target);
}));

if (staticErrors.length || !live.ok) {
  console.error('❌ MOBILE UX GATE FAILED (zavient.com):');
  for (const e of [...staticErrors.slice(0, 15), ...live.errors]) console.error('  -', e);
  process.exit(1);
}

const liveNote = live.skipped
  ? 'static contract only (no local browser)'
  : live.results.map((r) => `${r.route} [hdr=${r.headerHeight}px, h1=${r.h1Top}px, ovf=${r.scrollWidth - r.innerWidth}px, drawer=OK]`).join(' · ');
console.log(`✅ Mobile UX Gate PASS (zavient.com): ${files.length} pages static OK · 390x844 live: ${liveNote}`);
