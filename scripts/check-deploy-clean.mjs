#!/usr/bin/env node
/**
 * Fail-closed pre-deploy guard ensuring production deploys only ship committed, pushed git state.
 *
 * Root cause prevented (Dec 2026): a local Mac `wrangler deploy` compiled 8 untracked AI 2026 pages
 * into `dist/` and pushed 110 pages live while `origin/master` still only had 102 pages, breaking
 * GitHub Actions IndexNow sitemap parity until it timed out after 15m50s.
 *
 * Usage:
 *   node scripts/check-deploy-clean.mjs              # Production mode (default): strict fail-closed
 *   node scripts/check-deploy-clean.mjs --preview    # Preview mode: allowed ONLY on non-prod branches
 *   node scripts/check-deploy-clean.mjs --no-fetch   # Skip `git fetch` (uses local origin/<branch> ref)
 */

import { execFileSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Repo-relative path prefixes and root files that directly affect the built site or Worker deploy.
 * Unrelated local scratch docs (e.g. docs/*.html, STATE.jsonl, .claude/) are intentionally excluded
 * so housekeeping notes do not cause false alarms, while ANY site/worker/config change fails closed.
 */
export const BUILD_AFFECTING_PREFIXES = [
  'src/',
  'public/',
  'worker/',
  'workers/',
  'functions/',
  'pages/',
  'content/',
  'ask-ai-migrations/',
  'migrations/',
];

export const BUILD_AFFECTING_ROOT_FILES = new Set([
  'package.json',
  'package-lock.json',
  'wrangler.jsonc',
  'wrangler.json',
  'wrangler.toml',
  'tsconfig.json',
  '_headers',
  '_redirects',
]);

const BUILD_AFFECTING_ROOT_PATTERNS = [
  /^astro\.config\.(?:mjs|cjs|js|ts)$/,
  /^wrangler(?:\.[^/]+)?\.(?:jsonc|json|toml)$/,
];

/** Normalize a porcelain path (strip quotes, handle rename `old -> new`, convert backslashes). */
export function normalizeStatusPath(rawPath) {
  let p = String(rawPath || '').trim();
  if (p.includes(' -> ')) p = p.split(' -> ').pop().trim();
  if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** True when a repo-relative path affects the deployed site or Worker bundle. */
export function isBuildAffectingPath(relPath) {
  const norm = normalizeStatusPath(relPath);
  if (!norm) return false;
  if (BUILD_AFFECTING_ROOT_FILES.has(norm)) return true;
  if (BUILD_AFFECTING_ROOT_PATTERNS.some((re) => re.test(norm))) return true;
  return BUILD_AFFECTING_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

/**
 * Parse `git status --porcelain=v1 -uall` output into structured entries.
 * Each line has 2 status chars + space + path.
 */
export function parsePorcelainStatus(stdout) {
  const entries = [];
  for (const rawLine of String(stdout || '').split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const code = rawLine.slice(0, 2);
    const rawPath = rawLine.slice(3);
    const path = normalizeStatusPath(rawPath);
    if (!path) continue;
    entries.push({ code, path, untracked: code === '??' });
  }
  return entries;
}

/** Default synchronous git runner. Returns { ok, stdout, stderr }. */
export function runGit(cwd, args, { timeout = 15000 } = {}) {
  try {
    const stdout = execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout.trimEnd(), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err?.stdout || '').trimEnd(),
      stderr: String(err?.stderr || err?.message || '').trim(),
    };
  }
}

/** Detect the production branch from origin/HEAD or local master/main refs. */
export function detectProdBranch(cwd, git = runGit) {
  const sym = git(cwd, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (sym.ok && sym.stdout.startsWith('origin/')) {
    return sym.stdout.slice('origin/'.length).trim();
  }
  for (const candidate of ['master', 'main']) {
    if (git(cwd, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${candidate}`]).ok) {
      return candidate;
    }
  }
  return 'master';
}

/**
 * Evaluate whether the working tree & git sync state are safe for deployment.
 * Returns `{ ok: boolean, mode: 'production'|'preview', branch, prodBranch, dirtyBuildFiles, ahead, behind, errors: string[], warnings: string[] }`.
 */
export function checkDeployClean({
  cwd = process.cwd(),
  preview = false,
  skipFetch = false,
  prodBranch: forcedProdBranch = null,
  git = runGit,
} = {}) {
  const errors = [];
  const warnings = [];
  const mode = preview ? 'preview' : 'production';

  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  if (!top.ok || !top.stdout.trim()) {
    return {
      ok: false,
      mode,
      branch: null,
      prodBranch: forcedProdBranch || 'master',
      dirtyBuildFiles: [],
      ahead: 0,
      behind: 0,
      errors: [`Not inside a git repository (${cwd}): ${top.stderr || 'git rev-parse failed'}`],
      warnings,
    };
  }
  const repoRoot = top.stdout.trim();

  const branchRes = git(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchRes.ok ? branchRes.stdout.trim() : '';
  if (!branch || branch === 'HEAD') {
    errors.push('Detached HEAD detected. Check out a branch before deploying.');
  }

  const prodBranch = forcedProdBranch || detectProdBranch(repoRoot, git);

  const statusRes = git(repoRoot, ['status', '--porcelain=v1', '-uall']);
  if (!statusRes.ok) {
    errors.push(`Could not inspect git status: ${statusRes.stderr}`);
  }
  const entries = statusRes.ok ? parsePorcelainStatus(statusRes.stdout) : [];
  const dirtyBuildFiles = entries.filter((e) => isBuildAffectingPath(e.path));

  if (preview) {
    if (branch === prodBranch) {
      errors.push(
        `Preview mode (--preview) cannot run on production branch '${prodBranch}'. ` +
        `Check out a feature branch for preview deploys, or run production deploy without --preview.`
      );
    }
    if (dirtyBuildFiles.length > 0) {
      warnings.push(
        `Preview deploy on branch '${branch}' includes ${dirtyBuildFiles.length} uncommitted build file(s): ` +
        dirtyBuildFiles.slice(0, 8).map((f) => `${f.code} ${f.path}`).join(', ')
      );
    }
    return {
      ok: errors.length === 0,
      mode,
      branch,
      prodBranch,
      dirtyBuildFiles,
      ahead: 0,
      behind: 0,
      errors,
      warnings,
    };
  }

  // Production mode: strict fail-closed checks
  if (branch && branch !== 'HEAD' && branch !== prodBranch) {
    errors.push(
      `Production deploy must run from '${prodBranch}', not '${branch}'. ` +
      `For a branch preview, run \`npm run deploy:preview\` (or \`npx wrangler preview\`).`
    );
  }

  if (dirtyBuildFiles.length > 0) {
    const sample = dirtyBuildFiles
      .slice(0, 12)
      .map((f) => `  ${f.code} ${f.path}`)
      .join('\n');
    const extra = dirtyBuildFiles.length > 12 ? `\n  ... and ${dirtyBuildFiles.length - 12} more` : '';
    errors.push(
      `Found ${dirtyBuildFiles.length} uncommitted/untracked build-affecting file(s):\n${sample}${extra}\n` +
      `Commit and push these files before deploying to production so live zavient.com matches git/GitHub Actions.`
    );
  }

  // Upstream sync check against origin/<prodBranch>
  if (!skipFetch) {
    const fetched = git(repoRoot, ['fetch', '--quiet', 'origin', prodBranch]);
    if (!fetched.ok) {
      errors.push(
        `Could not fetch origin/${prodBranch} to verify upstream sync (${fetched.stderr || 'fetch failed'}). ` +
        `Check network/git remote before deploying to production.`
      );
    }
  }

  let ahead = 0;
  let behind = 0;
  const remoteRef = `origin/${prodBranch}`;
  const verifyRemote = git(repoRoot, ['rev-parse', '--verify', '--quiet', remoteRef]);
  if (!verifyRemote.ok) {
    errors.push(`Remote tracking ref '${remoteRef}' not found. Run \`git fetch origin ${prodBranch}\` first.`);
  } else {
    const counts = git(repoRoot, ['rev-list', '--left-right', '--count', `HEAD...${remoteRef}`]);
    if (!counts.ok) {
      errors.push(`Could not compare HEAD against ${remoteRef}: ${counts.stderr}`);
    } else {
      const parts = counts.stdout.trim().split(/\s+/).map((n) => Number.parseInt(n, 10));
      ahead = Number.isFinite(parts[0]) ? parts[0] : 0;
      behind = Number.isFinite(parts[1]) ? parts[1] : 0;
      if (ahead > 0) {
        errors.push(
          `Local HEAD is ${ahead} commit(s) ahead of ${remoteRef} (unpushed commits). ` +
          `Run \`git push origin ${prodBranch}\` before deploying so GitHub Actions builds the exact same commit.`
        );
      }
      if (behind > 0) {
        errors.push(
          `Local HEAD is ${behind} commit(s) behind ${remoteRef}. ` +
          `Pull/rebase from ${remoteRef} before deploying so you do not overwrite newer production commits.`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    mode,
    branch,
    prodBranch,
    dirtyBuildFiles,
    ahead,
    behind,
    errors,
    warnings,
  };
}

function main() {
  const args = process.argv.slice(2);
  const preview = args.includes('--preview');
  const skipFetch = args.includes('--no-fetch');
  const cwdFlagIdx = args.indexOf('--cwd');
  const cwd = cwdFlagIdx >= 0 && args[cwdFlagIdx + 1] ? resolve(args[cwdFlagIdx + 1]) : process.cwd();

  const result = checkDeployClean({ cwd, preview, skipFetch });
  for (const w of result.warnings) {
    process.stderr.write(`[check-deploy-clean] WARNING: ${w}\n`);
  }
  if (!result.ok) {
    process.stderr.write(`[check-deploy-clean] BLOCKED (${result.mode} deploy):\n`);
    for (const err of result.errors) {
      process.stderr.write(`- ${err}\n`);
    }
    process.exit(1);
  }
  console.log(
    `[check-deploy-clean] OK (${result.mode} deploy on '${result.branch}'` +
    (result.mode === 'production' ? `, synced with origin/${result.prodBranch}, 0 dirty build files` : '') +
    ')'
  );
}

if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  main();
}
