import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  checkDeployClean,
  isBuildAffectingPath,
  parsePorcelainStatus,
} from '../scripts/check-deploy-clean.mjs';
import { diffSitemaps, formatSitemapDiff } from '../scripts/indexnow.mjs';

function gitIn(dir, args) {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function makeTempRepoWithOrigin() {
  const base = mkdtempSync(join(tmpdir(), 'zavient-deploy-guard-'));
  const bare = join(base, 'origin.git');
  const work = join(base, 'work');
  mkdirSync(bare, { recursive: true });
  mkdirSync(work, { recursive: true });

  gitIn(bare, ['init', '--bare', '--initial-branch=master']);
  gitIn(work, ['init', '--initial-branch=master']);
  gitIn(work, ['config', 'user.email', 'test@zavient.com']);
  gitIn(work, ['config', 'user.name', 'Test Runner']);
  gitIn(work, ['remote', 'add', 'origin', bare]);

  mkdirSync(join(work, 'src', 'pages'), { recursive: true });
  writeFileSync(join(work, 'src', 'pages', 'index.astro'), '<h1>Hello</h1>\n');
  writeFileSync(join(work, 'package.json'), '{"name":"test-site"}\n');
  gitIn(work, ['add', '.']);
  gitIn(work, ['commit', '-m', 'init']);
  gitIn(work, ['push', '-u', 'origin', 'master']);
  gitIn(work, ['remote', 'set-head', 'origin', 'master']);

  return {
    base,
    bare,
    work,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

describe('check-deploy-clean path classification', () => {
  it('flags site, worker, migration, and config paths as build-affecting', () => {
    for (const p of [
      'src/pages/ai-2026.astro',
      'src/data/ai-2026-industries.json',
      'public/assets/ai-2026-chart.png',
      'worker/index.js',
      'ask-ai-migrations/001.sql',
      'astro.config.mjs',
      'package.json',
      'package-lock.json',
      'wrangler.jsonc',
    ]) {
      assert.equal(isBuildAffectingPath(p), true, `expected build-affecting: ${p}`);
    }
  });

  it('ignores non-deployed housekeeping docs and local state files', () => {
    for (const p of [
      'STATE.jsonl',
      'STATUS-2026-12-14.md',
      'docs/year-in-ai-work-2026-brief.html',
      '.claude/settings.json',
      '.lesson-bank/HABITS.md',
      'scripts/atlas.py',
    ]) {
      assert.equal(isBuildAffectingPath(p), false, `expected ignored: ${p}`);
    }
  });

  it('parses porcelain v1 status including untracked and renamed files', () => {
    const out = [
      '?? src/pages/ai-2026.astro',
      ' M src/pages/press.astro',
      'A  public/assets/chart.png',
      'R  src/pages/old.astro -> src/pages/new.astro',
      '?? docs/notes.md',
    ].join('\n');
    const parsed = parsePorcelainStatus(out);
    assert.equal(parsed.length, 5);
    assert.deepEqual(
      parsed.filter((e) => isBuildAffectingPath(e.path)).map((e) => e.path),
      [
        'src/pages/ai-2026.astro',
        'src/pages/press.astro',
        'public/assets/chart.png',
        'src/pages/new.astro',
      ]
    );
  });
});

describe('check-deploy-clean git enforcement (real temp repo)', () => {
  it('passes when synced with origin/master and build files are clean (even with untracked scratch docs)', () => {
    const repo = makeTempRepoWithOrigin();
    try {
      mkdirSync(join(repo.work, 'docs'), { recursive: true });
      writeFileSync(join(repo.work, 'docs', 'scratch-brief.html'), '<p>notes</p>');
      writeFileSync(join(repo.work, 'STATE.jsonl'), '{}\n');
      const res = checkDeployClean({ cwd: repo.work });
      assert.equal(res.ok, true, res.errors.join('; '));
      assert.equal(res.branch, 'master');
      assert.equal(res.ahead, 0);
      assert.equal(res.behind, 0);
      assert.equal(res.dirtyBuildFiles.length, 0);
    } finally {
      repo.cleanup();
    }
  });

  it('blocks production deploy when an untracked page exists in src/pages/', () => {
    const repo = makeTempRepoWithOrigin();
    try {
      writeFileSync(join(repo.work, 'src', 'pages', 'ai-2026.astro'), '<h1>Untracked</h1>\n');
      const res = checkDeployClean({ cwd: repo.work });
      assert.equal(res.ok, false);
      assert.equal(res.dirtyBuildFiles.length, 1);
      assert.match(res.errors.join('\n'), /ai-2026\.astro/);
    } finally {
      repo.cleanup();
    }
  });

  it('blocks production deploy when a tracked site file is modified or staged-uncommitted', () => {
    const repo = makeTempRepoWithOrigin();
    try {
      writeFileSync(join(repo.work, 'src', 'pages', 'index.astro'), '<h1>Edited</h1>\n');
      gitIn(repo.work, ['add', 'src/pages/index.astro']);
      const res = checkDeployClean({ cwd: repo.work });
      assert.equal(res.ok, false);
      assert.equal(res.dirtyBuildFiles.length, 1);
      assert.match(res.errors.join('\n'), /index\.astro/);
    } finally {
      repo.cleanup();
    }
  });

  it('blocks production deploy when HEAD has unpushed commits ahead of origin/master', () => {
    const repo = makeTempRepoWithOrigin();
    try {
      writeFileSync(join(repo.work, 'src', 'pages', 'index.astro'), '<h1>Committed not pushed</h1>\n');
      gitIn(repo.work, ['add', 'src/pages/index.astro']);
      gitIn(repo.work, ['commit', '-m', 'local only commit']);
      const res = checkDeployClean({ cwd: repo.work });
      assert.equal(res.ok, false);
      assert.equal(res.ahead, 1);
      assert.match(res.errors.join('\n'), /ahead of origin\/master/);
    } finally {
      repo.cleanup();
    }
  });

  it('blocks production deploy when HEAD is behind origin/master', () => {
    const repo = makeTempRepoWithOrigin();
    const other = join(repo.base, 'other');
    try {
      gitIn(repo.base, ['clone', repo.bare, other]);
      gitIn(other, ['config', 'user.email', 'other@zavient.com']);
      gitIn(other, ['config', 'user.name', 'Other']);
      writeFileSync(join(other, 'src', 'pages', 'index.astro'), '<h1>Remote newer</h1>\n');
      gitIn(other, ['add', '.']);
      gitIn(other, ['commit', '-m', 'remote commit']);
      gitIn(other, ['push', 'origin', 'master']);

      const res = checkDeployClean({ cwd: repo.work });
      assert.equal(res.ok, false);
      assert.equal(res.behind, 1);
      assert.match(res.errors.join('\n'), /behind origin\/master/);
    } finally {
      repo.cleanup();
    }
  });

  it('allows --preview ONLY on a non-production branch and rejects --preview on master', () => {
    const repo = makeTempRepoWithOrigin();
    try {
      const onMaster = checkDeployClean({ cwd: repo.work, preview: true });
      assert.equal(onMaster.ok, false);
      assert.match(onMaster.errors.join('\n'), /cannot run on production branch/i);

      gitIn(repo.work, ['checkout', '-b', 'feat/preview-test']);
      writeFileSync(join(repo.work, 'src', 'pages', 'draft.astro'), '<h1>Draft</h1>\n');
      const onFeature = checkDeployClean({ cwd: repo.work, preview: true });
      assert.equal(onFeature.ok, true, onFeature.errors.join('; '));
      assert.equal(onFeature.warnings.length, 1);
    } finally {
      repo.cleanup();
    }
  });
});

describe('indexnow sitemap diff diagnostics', () => {
  it('surfaces exact URL diff and drift hint when live has extra URLs absent from git build', () => {
    const buildXml = '<urlset><url><loc>https://zavient.com/</loc></url></urlset>';
    const liveXml =
      '<urlset><url><loc>https://zavient.com/</loc></url><url><loc>https://zavient.com/ai-2026.html</loc></url></urlset>';
    const diff = diffSitemaps(liveXml, buildXml);
    assert.equal(diff.exactMatch, false);
    assert.equal(diff.liveCount, 2);
    assert.equal(diff.buildCount, 1);
    assert.deepEqual(diff.onlyLive, ['https://zavient.com/ai-2026.html']);
    assert.deepEqual(diff.onlyBuild, []);
    const text = formatSitemapDiff(diff);
    assert.match(text, /live=2 URL\(s\), git build=1 URL\(s\)/);
    assert.match(text, /\+live\s+https:\/\/zavient\.com\/ai-2026\.html/);
    assert.match(text, /uncommitted\/untracked local deploy/i);
  });

  it('reports exactMatch=true when sitemaps are identical', () => {
    const xml = '<urlset><url><loc>https://zavient.com/</loc></url></urlset>';
    const diff = diffSitemaps(xml, xml);
    assert.equal(diff.exactMatch, true);
    assert.equal(diff.onlyLive.length, 0);
    assert.equal(diff.onlyBuild.length, 0);
  });

  it('surfaces stale <lastmod> URLs and Cloudflare build hint when URL sets match but dates differ', () => {
    const liveXml =
      '<urlset><url><loc>https://zavient.com/ai-consulting/ai-consulting-services.html</loc><lastmod>2026-12-04</lastmod></url></urlset>';
    const buildXml =
      '<urlset><url><loc>https://zavient.com/ai-consulting/ai-consulting-services.html</loc><lastmod>2027-01-01</lastmod></url></urlset>';
    const diff = diffSitemaps(liveXml, buildXml);
    assert.equal(diff.exactMatch, false);
    assert.equal(diff.onlyLive.length, 0);
    assert.equal(diff.onlyBuild.length, 0);
    assert.deepEqual(diff.lastmodDiffs, [
      {
        url: 'https://zavient.com/ai-consulting/ai-consulting-services.html',
        liveLastmod: '2026-12-04',
        buildLastmod: '2027-01-01',
      },
    ]);
    const text = formatSitemapDiff(diff);
    assert.match(text, /stale-lastmod=1/);
    assert.match(text, /2026-12-04 -> 2027-01-01/);
    assert.match(text, /Cloudflare Workers Builds/i);
  });
});
