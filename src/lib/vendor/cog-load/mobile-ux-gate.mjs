/**
 * Shared Mobile-Optimization Gate (canonical name: "Mobile UX Gate") for zavient.com & zarlent.com.
 * Zero-dependency real 390x844 headless Chrome CDP verifier + static HTML contract check.
 * Enforces NN/G, web.dev, Baymard, and Apple HIG mobile best practices:
 *   1. Viewport meta present with no zoom lock.
 *   2. Accessible hamburger menu toggle (`data-mobile-nav-toggle`, `aria-expanded`, `aria-controls`).
 *   3. Single-row mobile header <= 72px tall (< 9% of 844px viewport) with <= 3 visible links/CTAs.
 *   4. Primary <h1> starts high above the fold (y <= 220px at 390x844).
 *   5. Zero horizontal overflow (scrollWidth <= innerWidth) at 390x844.
 *   6. Touch targets >= 40px (target 44px), body font >= 16px, compact floating FAB (<= 48px tall).
 *   7. Real click-to-open and click-to-close mobile drawer E2E in headless Chrome.
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

export const MOBILE_UX_LIMITS = Object.freeze({
  viewportWidth: 390,
  viewportHeight: 844,
  maxHeaderHeightPx: 72,
  maxVisibleNavLinks: 3,
  maxH1TopPx: 220,
  minTapTargetPx: 40,
  minBodyFontPx: 16,
  maxFloatingFabHeightPx: 48,
});

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fast static HTML contract check (runs on every page, zero browser needed). */
export function auditMobileHtmlStructure(html, label = 'page') {
  const errors = [];
  const raw = String(html || '');

  const vp = raw.match(/<meta\b[^>]*name=["']viewport["'][^>]*>/i)?.[0] || '';
  if (!vp || !/width=device-width/i.test(vp)) {
    errors.push(`${label}: missing responsive <meta name="viewport" content="width=device-width, initial-scale=1">`);
  }
  if (/user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(vp)) {
    errors.push(`${label}: viewport meta locks pinch-zoom (WCAG failure)`);
  }

  const toggleMatch = raw.match(/<button\b[^>]*data-mobile-nav-toggle[^>]*>/i)?.[0] || '';
  if (!toggleMatch) {
    errors.push(`${label}: missing mobile hamburger button (data-mobile-nav-toggle)`);
  } else {
    if (!/aria-expanded=["']false["']/i.test(toggleMatch)) {
      errors.push(`${label}: hamburger button must declare aria-expanded="false"`);
    }
    const ctrl = toggleMatch.match(/aria-controls=["']([^"']+)["']/i)?.[1] || '';
    if (!ctrl) {
      errors.push(`${label}: hamburger button must declare aria-controls="<drawer-id>"`);
    } else if (!new RegExp(`id=["']${ctrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`, 'i').test(raw)) {
      errors.push(`${label}: hamburger aria-controls="${ctrl}" target element not found`);
    }
  }

  return { ok: errors.length === 0, errors };
}

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^\/+/, '');
      let target = join(distDir, rel);
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
      if (!existsSync(target) && existsSync(`${target}.html`)) target = `${target}.html`;
      if (!existsSync(target) || statSync(target).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[extname(target).toLowerCase()] || 'application/octet-stream' });
      res.end(readFileSync(target));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function launchChromeCdp() {
  const bin = CHROME_PATHS.find((p) => existsSync(p));
  if (!bin || typeof WebSocket === 'undefined') return null;
  const userDataDir = mkdtempSync(join(tmpdir(), 'mobile-ux-gate-'));
  const port = 19222 + Math.floor(Math.random() * 2000);
  const proc = spawn(bin, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = '';
  for (let i = 0; i < 40; i += 1) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await resp.json();
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) { wsUrl = pageTarget.webSocketDebuggerUrl; break; }
    } catch { /* wait */ }
    await sleep(100);
  }
  if (!wsUrl) {
    proc.kill('SIGKILL');
    rmSync(userDataDir, { recursive: true, force: true });
    return null;
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message || 'CDP error'));
      else res(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = nextId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const close = () => {
    try { ws.close(); } catch { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch { /* ignore */ }
    try { rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch { /* temp OS cleanup */ }
  };
  return { send, close };
}

/**
 * Live 390x844 headless Chrome CDP pixel & interaction audit across representative dist/ routes.
 */
export async function auditMobileDistLive(distDir, routes = ['/'], { limits = MOBILE_UX_LIMITS, requireBrowser = false } = {}) {
  const cdp = await launchChromeCdp();
  if (!cdp) {
    if (requireBrowser) return { ok: false, skipped: false, results: [], errors: ['Local headless Chrome not available for live 390x844 audit'] };
    return { ok: true, skipped: true, results: [], errors: [] };
  }
  const { server, baseUrl } = await startStaticServer(distDir);
  const errors = [];
  const results = [];
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*', '*cloudflareinsights.com*', '*go.zavient.com*'] });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: limits.viewportWidth,
      height: limits.viewportHeight,
      deviceScaleFactor: 2,
      mobile: true,
    });

    const evalJson = async (expr) => {
      const r = await cdp.send('Runtime.evaluate', { expression: `JSON.stringify((${expr})())`, returnByValue: true });
      return JSON.parse(r?.result?.value || '{}');
    };

    for (const routePath of routes) {
      await cdp.send('Page.navigate', { url: `${baseUrl}${routePath}` });
      await sleep(350);

      const m = await evalJson(`() => {
        const header = document.querySelector('header.top') || document.querySelector('body > nav');
        const headerRect = header ? header.getBoundingClientRect() : null;
        const h1 = document.querySelector('h1');
        const h1Rect = h1 ? h1.getBoundingClientRect() : null;
        const toggle = document.querySelector('[data-mobile-nav-toggle]');
        const toggleRect = toggle ? toggle.getBoundingClientRect() : null;
        const drawerId = toggle ? toggle.getAttribute('aria-controls') : null;
        const drawer = drawerId ? document.getElementById(drawerId) : null;
        const isVisible = (el) => {
          if (!el) return false;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 1 && r.height > 1;
        };
        const visibleNavLinks = header
          ? [...header.querySelectorAll('a')].filter((a) => isVisible(a) && (!drawer || !drawer.contains(a))).map((a) => a.textContent.trim())
          : [];
        const fab = document.querySelector('.ask-ai-fab');
        const fabRect = fab && isVisible(fab) ? fab.getBoundingClientRect() : null;
        const bodyFontPx = parseFloat(getComputedStyle(document.body).fontSize) || 0;
        return {
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          headerHeight: headerRect ? Math.round(headerRect.height) : 0,
          h1Top: h1Rect ? Math.round(h1Rect.top) : null,
          visibleNavLinks,
          toggleVisible: isVisible(toggle),
          toggleWidth: toggleRect ? Math.round(toggleRect.width) : 0,
          toggleHeight: toggleRect ? Math.round(toggleRect.height) : 0,
          drawerVisibleBefore: isVisible(drawer),
          fabHeight: fabRect ? Math.round(fabRect.height) : 0,
          bodyFontPx,
        };
      }`);

      let drawerOpened = false;
      let drawerClosed = false;
      if (m.toggleVisible) {
        const toggled = await evalJson(`() => {
          const t = document.querySelector('[data-mobile-nav-toggle]');
          const d = t && document.getElementById(t.getAttribute('aria-controls') || '');
          t.click();
          const opened = t.getAttribute('aria-expanded') === 'true' && Boolean(d) && getComputedStyle(d).display !== 'none' && !d.hidden;
          t.click();
          const closed = t.getAttribute('aria-expanded') === 'false' && (!d || d.hidden || getComputedStyle(d).display === 'none');
          return { opened, closed };
        }`);
        drawerOpened = Boolean(toggled.opened);
        drawerClosed = Boolean(toggled.closed);
      }

      const routeErrors = [];
      if (m.scrollWidth > m.innerWidth + 1) routeErrors.push(`horizontal overflow ${m.scrollWidth}px > ${m.innerWidth}px`);
      if (!m.headerHeight || m.headerHeight > limits.maxHeaderHeightPx) {
        routeErrors.push(`mobile header height ${m.headerHeight}px exceeds ${limits.maxHeaderHeightPx}px max`);
      }
      if (m.visibleNavLinks.length > limits.maxVisibleNavLinks) {
        routeErrors.push(`${m.visibleNavLinks.length} visible top-bar links (${m.visibleNavLinks.join(', ')}) exceeds max ${limits.maxVisibleNavLinks}`);
      }
      if (!m.toggleVisible) routeErrors.push('hamburger toggle not visible at 390px');
      else if (m.toggleWidth < limits.minTapTargetPx || m.toggleHeight < limits.minTapTargetPx) {
        routeErrors.push(`hamburger tap target ${m.toggleWidth}x${m.toggleHeight}px < ${limits.minTapTargetPx}px`);
      }
      if (m.drawerVisibleBefore) routeErrors.push('mobile drawer starts open instead of collapsed');
      if (m.toggleVisible && (!drawerOpened || !drawerClosed)) {
        routeErrors.push(`mobile drawer toggle failed (opened=${drawerOpened}, closed=${drawerClosed})`);
      }
      if (m.h1Top !== null && m.h1Top > limits.maxH1TopPx) {
        routeErrors.push(`<h1> starts at y=${m.h1Top}px (must be <= ${limits.maxH1TopPx}px so hero is above fold)`);
      }
      if (m.bodyFontPx < limits.minBodyFontPx) routeErrors.push(`body font ${m.bodyFontPx}px < ${limits.minBodyFontPx}px`);
      if (m.fabHeight > limits.maxFloatingFabHeightPx) {
        routeErrors.push(`floating Ask AI pill ${m.fabHeight}px tall on mobile (max ${limits.maxFloatingFabHeightPx}px)`);
      }

      results.push({ route: routePath, ...m, drawerOpened, drawerClosed, ok: routeErrors.length === 0, errors: routeErrors });
      for (const e of routeErrors) errors.push(`${routePath}: ${e}`);
    }
  } finally {
    cdp.close();
    server.close();
  }
  return { ok: errors.length === 0, skipped: false, results, errors };
}
