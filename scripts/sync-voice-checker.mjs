// Copies Russell's "sounds human" checker (the longform-article skill) into this repo, so the site build can run it
// on Cloudflare, where ~/.claude does not exist. Run after the skill changes: node scripts/sync-voice-checker.mjs
// tests/content-quality.test.mjs fails on this Mac when the copy and the skill differ.
import { copyFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const SKILL_DIR = join(homedir(), '.claude/skills/longform-article');
export const VENDOR_DIR = new URL('../src/lib/vendor/longform/', import.meta.url).pathname;
export const FILES = { 'scripts/check-article.mjs': 'check-article.mjs', 'kill-list.json': 'kill-list.json', 'references/voice-profile.json': 'voice-profile.json' };

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(VENDOR_DIR, { recursive: true });
  for (const [from, to] of Object.entries(FILES)) copyFileSync(join(SKILL_DIR, from), join(VENDOR_DIR, to));
  console.log(`copied ${Object.keys(FILES).length} files from ${SKILL_DIR} to ${VENDOR_DIR}`);
}
