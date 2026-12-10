(() => {
  const cfg = Object.assign({
    indexUrl: '/assets/site-search-index.json',
    logUrl: '/api/search-log',
    placeholder: 'Search guides, tools, industries, or stacks...',
    emptyCtaText: 'Book a free 30-minute diagnostic',
    emptyCtaHref: '/#diagnostic',
  }, window.SiteSearchConfig || {});

  let indexPromise = null;
  let indexData = null;
  let docsPrepared = [];
  let suggestionPool = [];
  let activeIdx = 0;
  let currentResults = [];
  let currentSuggestions = [];
  let logTimer = null;
  const loggedQueries = new Set();

  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s/+.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokenize = (s) => norm(s).split(/\s+/).filter((t) => t.length >= 2);

  function editWithinOne(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i += 1; j += 1; continue; }
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else { i += 1; j += 1; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
  }

  function prepareIndex(data) {
    indexData = data;
    const seenSugg = new Set();
    const pool = [];
    const addSugg = (label, priority) => {
      const clean = String(label || '').replace(/\s+/g, ' ').trim();
      const key = norm(clean);
      if (!key || key.length < 4 || key.length > 68 || seenSugg.has(key)) return;
      seenSugg.add(key);
      pool.push({ label: clean, norm: key, priority });
    };
    for (const p of data.popular || []) addSugg(p, 3);
    docsPrepared = (data.docs || []).map((doc) => {
      const titleNorm = norm(doc.t);
      const h1Norm = norm(doc.h || '');
      const descNorm = norm(doc.d || '');
      const urlNorm = norm(doc.u.replace(/\.html$/i, '').replace(/[/_-]+/g, ' '));
      const headings = Array.isArray(doc.k) ? doc.k : [];
      const headingsNorm = headings.map(norm).join(' | ');
      const words = [...new Set(tokenize(`${titleNorm} ${h1Norm} ${headingsNorm} ${urlNorm} ${descNorm}`))];
      addSugg(doc.t.split(':')[0].split('—')[0].trim(), 2);
      for (const h of headings.slice(0, 3)) addSugg(h, 1);
      return { doc, titleNorm, h1Norm, descNorm, urlNorm, headingsNorm, words };
    });
    suggestionPool = pool;
  }

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(cfg.indexUrl, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('index load failed'))))
        .then((data) => { prepareIndex(data); return data; })
        .catch(() => { indexPromise = null; return null; });
    }
    return indexPromise;
  }

  function expandTokens(tokens) {
    const syn = (indexData && indexData.synonyms) || {};
    const expanded = [];
    for (const t of tokens) {
      const alts = [t];
      if (Object.hasOwn(syn, t)) {
        for (const phrase of syn[t]) {
          for (const w of tokenize(phrase)) if (!alts.includes(w)) alts.push(w);
        }
      }
      expanded.push(alts);
    }
    return expanded;
  }

  function runSearch(rawQuery) {
    const q = norm(rawQuery);
    if (!q || !docsPrepared.length) return [];
    const tokens = tokenize(q);
    if (!tokens.length) return [];
    const groups = expandTokens(tokens);
    const scored = [];

    for (const item of docsPrepared) {
      let score = 0;
      let matchedGroups = 0;
      if (item.titleNorm.includes(q)) score += 65;
      else if (item.h1Norm && item.h1Norm.includes(q)) score += 55;
      else if (item.headingsNorm.includes(q)) score += 36;
      else if (item.descNorm.includes(q)) score += 24;

      for (const alts of groups) {
        let best = 0;
        for (let ai = 0; ai < alts.length; ai += 1) {
          const term = alts[ai];
          const weight = ai === 0 ? 1 : 0.65;
          let pts = 0;
          if (item.titleNorm.includes(term)) pts += 24;
          if (item.h1Norm && item.h1Norm.includes(term)) pts += 18;
          if (item.headingsNorm.includes(term)) pts += 14;
          if (item.urlNorm.includes(term)) pts += 12;
          if (item.descNorm.includes(term)) pts += 8;
          if (pts === 0 && term.length >= 4) {
            if (item.words.some((w) => w.startsWith(term))) pts += 11;
            else if (item.words.some((w) => w.length >= 4 && editWithinOne(term, w))) pts += 6;
          }
          if (pts * weight > best) best = pts * weight;
        }
        if (best > 0) {
          score += best;
          matchedGroups += 1;
        }
      }
      if (matchedGroups === 0) continue;
      if (matchedGroups === groups.length && groups.length > 1) score += 22;
      if (item.doc.u === '/') score *= 0.6;
      scored.push({ doc: item.doc, score });
    }
    scored.sort((a, b) => b.score - a.score || a.doc.t.localeCompare(b.doc.t));
    return scored.slice(0, 10).map((s) => s.doc);
  }

  function getSuggestions(rawQuery) {
    if (!indexData) return [];
    const q = norm(rawQuery);
    if (!q) return (indexData.popular || []).slice(0, 6);
    const tokens = tokenize(q);
    const scored = [];
    for (const s of suggestionPool) {
      if (s.norm === q) continue;
      let pts = 0;
      if (s.norm.startsWith(q)) pts = 40 + s.priority * 4;
      else if (s.norm.includes(q)) pts = 24 + s.priority * 3;
      else if (tokens.length && tokens.every((t) => s.norm.includes(t))) pts = 16 + s.priority * 2;
      if (pts > 0) scored.push({ label: s.label, pts });
    }
    scored.sort((a, b) => b.pts - a.pts || a.label.length - b.label.length);
    return scored.slice(0, 4).map((s) => s.label);
  }

  function highlight(text, rawQuery) {
    const safe = esc(text);
    const tokens = tokenize(rawQuery).filter((t) => t.length >= 2).slice(0, 5);
    if (!tokens.length) return safe;
    const re = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

  function sendLog(payload) {
    const qNorm = norm(payload.query);
    if (qNorm.length < 2) return;
    const body = JSON.stringify({
      query: String(payload.query || '').trim().slice(0, 160),
      resultCount: payload.resultCount ?? 0,
      clickedPath: payload.clickedPath || '',
      clickedTitle: payload.clickedTitle || '',
      eventType: payload.eventType || 'search',
      sourcePage: location.pathname || '/',
    });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(cfg.logUrl, new Blob([body], { type: 'application/json' }));
        return;
      }
      fetch(cfg.logUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        credentials: 'same-origin',
      }).catch(() => {});
    } catch {}
  }

  function scheduleSearchLog(rawQuery, resultCount) {
    clearTimeout(logTimer);
    const key = norm(rawQuery);
    if (key.length < 2) return;
    logTimer = setTimeout(() => {
      const sig = `${key}:${resultCount === 0 ? '0' : '1'}`;
      if (loggedQueries.has(sig)) return;
      loggedQueries.add(sig);
      sendLog({
        query: rawQuery,
        resultCount,
        eventType: resultCount === 0 ? 'zero_result' : 'search',
      });
    }, 1400);
  }

  function buildModal() {
    const backdrop = document.createElement('div');
    backdrop.className = 'ss-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML =
      '<div class="ss-dialog" role="dialog" aria-modal="true" aria-label="Site search">' +
        '<div class="ss-head">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' +
          `<input type="search" class="ss-input" autocomplete="off" spellcheck="false" placeholder="${esc(cfg.placeholder)}" aria-label="Search this site" />` +
          '<button type="button" class="ss-clear" hidden>Clear</button>' +
          '<button type="button" class="ss-close" aria-label="Close search">Esc</button>' +
        '</div>' +
        '<div class="ss-suggest">' +
          '<div class="ss-suggest-label">Popular searches</div>' +
          '<div class="ss-chips"></div>' +
        '</div>' +
        '<div class="ss-body">' +
          '<div class="ss-meta"></div>' +
          '<ul class="ss-list" role="listbox"></ul>' +
          '<div class="ss-empty" hidden></div>' +
        '</div>' +
        '<div class="ss-foot"><span>Up/Down to move · Enter to open · Tab to autocomplete</span><span>Instant search</span></div>' +
      '</div>';
    document.body.appendChild(backdrop);
    return backdrop;
  }

  function init() {
    const triggers = [...document.querySelectorAll('[data-site-search-open]')];
    if (!triggers.length) return;
    const backdrop = buildModal();
    const input = backdrop.querySelector('.ss-input');
    const clearBtn = backdrop.querySelector('.ss-clear');
    const closeBtn = backdrop.querySelector('.ss-close');
    const suggestBox = backdrop.querySelector('.ss-suggest');
    const suggestLabel = backdrop.querySelector('.ss-suggest-label');
    const chipsBox = backdrop.querySelector('.ss-chips');
    const bodyBox = backdrop.querySelector('.ss-body');
    const metaBox = backdrop.querySelector('.ss-meta');
    const listBox = backdrop.querySelector('.ss-list');
    const emptyBox = backdrop.querySelector('.ss-empty');
    let lastFocus = null;

    function keepVisibleInModal(el) {
      if (!el || !bodyBox) return;
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;
      if (top < bodyBox.scrollTop) bodyBox.scrollTop = top;
      else if (bottom > bodyBox.scrollTop + bodyBox.clientHeight) bodyBox.scrollTop = bottom - bodyBox.clientHeight;
    }

    function updateSelection(nextIdx) {
      const links = [...listBox.querySelectorAll('a')];
      if (!links.length) { activeIdx = 0; return; }
      activeIdx = (nextIdx + links.length) % links.length;
      links.forEach((a, i) => a.setAttribute('aria-selected', i === activeIdx ? 'true' : 'false'));
      keepVisibleInModal(links[activeIdx]);
    }

    function render() {
      const raw = input.value;
      clearBtn.hidden = !raw;
      currentSuggestions = getSuggestions(raw);
      if (currentSuggestions.length) {
        suggestBox.hidden = false;
        suggestLabel.textContent = norm(raw) ? 'Suggestions (Tab to complete)' : 'Popular searches';
        chipsBox.innerHTML = currentSuggestions
          .map((s) => `<button type="button" class="ss-chip" data-sugg="${esc(s)}">${esc(s)}</button>`)
          .join('');
      } else {
        suggestBox.hidden = true;
      }

      if (!norm(raw)) {
        currentResults = [];
        metaBox.textContent = indexData ? `${docsPrepared.length} pages indexed` : 'Loading index...';
        listBox.innerHTML = '';
        emptyBox.hidden = true;
        return;
      }

      const t0 = performance.now();
      currentResults = runSearch(raw);
      const ms = Math.max(0.1, performance.now() - t0).toFixed(1);
      activeIdx = 0;

      if (!currentResults.length) {
        metaBox.textContent = `0 matches (${ms} ms)`;
        listBox.innerHTML = '';
        emptyBox.hidden = false;
        emptyBox.innerHTML =
          `<p>No exact match for &ldquo;${esc(raw)}&rdquo; yet.</p>` +
          `<a class="ss-empty-cta" href="${esc(cfg.emptyCtaHref)}">${esc(cfg.emptyCtaText)}</a>`;
        scheduleSearchLog(raw, 0);
        return;
      }

      emptyBox.hidden = true;
      metaBox.textContent = `${currentResults.length} match${currentResults.length === 1 ? '' : 'es'} (${ms} ms)`;
      listBox.innerHTML = currentResults.map((doc, idx) =>
        `<li class="ss-item"><a href="${esc(doc.u)}" role="option" aria-selected="${idx === 0 ? 'true' : 'false'}" data-idx="${idx}">` +
          `<div class="ss-item-top"><span class="ss-title">${highlight(doc.t, raw)}</span><span class="ss-badge">${esc(doc.s)}</span></div>` +
          (doc.d ? `<div class="ss-desc">${highlight(doc.d, raw)}</div>` : '') +
        '</a></li>'
      ).join('');
      scheduleSearchLog(raw, currentResults.length);
    }

    function open() {
      lastFocus = document.activeElement;
      backdrop.hidden = false;
      document.body.style.overflow = 'hidden';
      input.focus();
      input.select();
      loadIndex().then(() => render());
      render();
    }

    function close() {
      if (backdrop.hidden) return;
      backdrop.hidden = true;
      document.body.style.overflow = '';
      clearTimeout(logTimer);
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    triggers.forEach((btn) => {
      btn.addEventListener('click', open);
      btn.addEventListener('mouseenter', () => { loadIndex(); }, { once: true });
      btn.addEventListener('focus', () => { loadIndex(); }, { once: true });
    });

    closeBtn.addEventListener('click', close);
    clearBtn.addEventListener('click', () => { input.value = ''; input.focus(); render(); });
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });

    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); updateSelection(activeIdx + 1); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); updateSelection(activeIdx - 1); return; }
      if (e.key === 'Tab' && currentSuggestions.length && norm(input.value)) {
        e.preventDefault();
        input.value = currentSuggestions[0];
        render();
        sendLog({ query: input.value, resultCount: currentResults.length, eventType: 'suggestion' });
        return;
      }
      if (e.key === 'Enter') {
        const chosen = currentResults[activeIdx];
        if (chosen) {
          e.preventDefault();
          clearTimeout(logTimer);
          sendLog({
            query: input.value,
            resultCount: currentResults.length,
            clickedPath: chosen.u,
            clickedTitle: chosen.t,
            eventType: 'click',
          });
          location.href = chosen.u;
        } else if (norm(input.value).length >= 2) {
          clearTimeout(logTimer);
          sendLog({ query: input.value, resultCount: 0, eventType: 'zero_result' });
        }
      }
    });

    chipsBox.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-sugg]');
      if (!chip) return;
      input.value = chip.getAttribute('data-sugg') || '';
      input.focus();
      render();
      sendLog({ query: input.value, resultCount: currentResults.length, eventType: 'suggestion' });
    });

    listBox.addEventListener('click', (e) => {
      const link = e.target.closest('a[data-idx]');
      if (!link) return;
      const doc = currentResults[Number(link.getAttribute('data-idx'))];
      if (!doc) return;
      clearTimeout(logTimer);
      sendLog({
        query: input.value,
        resultCount: currentResults.length,
        clickedPath: doc.u,
        clickedTitle: doc.t,
        eventType: 'click',
      });
    });

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        backdrop.hidden ? open() : close();
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        open();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
