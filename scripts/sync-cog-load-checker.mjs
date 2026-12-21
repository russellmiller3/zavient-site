// Copies Russell's shared low-cognitive-load sentence engine (~/.claude/hooks/lib) into this repo,
// so Cloudflare Workers Builds (where ~/.claude does not exist) runs the exact same 18-word gate.
// Run after updating ~/.claude/hooks/lib/sentence-cog-load.mjs: node scripts/sync-cog-load-checker.mjs
import { copyFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const SOURCE_DIR = join(homedir(), '.claude/hooks/lib');
export const VENDOR_DIR = new URL('../src/lib/vendor/cog-load/', import.meta.url).pathname;
export const FILES = ['sentence-cog-load.mjs', 'card-scannability.mjs', 'terse-copy-detector.mjs', 'above-fold-gate.mjs'];

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(VENDOR_DIR, { recursive: true });
  for (const name of FILES) copyFileSync(join(SOURCE_DIR, name), join(VENDOR_DIR, name));
  console.log(`copied ${FILES.length} files from ${SOURCE_DIR} to ${VENDOR_DIR}`);
}
