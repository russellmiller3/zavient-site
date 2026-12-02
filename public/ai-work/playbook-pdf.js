// Zavient 2-Page Board-Ready Industry Playbook PDF generator (ungated, client-side print-to-PDF).
// Used on /ai-index.html and every matching /industries/*.html page.
(() => {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  window.openZavientPlaybookPDF = (ind) => {
    if (!ind) return;
    const companiesHtml = (ind.companies || []).map((c) => {
      const pay = c.max_pay_k ? ` · to $${c.max_pay_k}K` : '';
      const badge = c.nov_2026_jobs ? `${c.nov_2026_jobs} live roles${pay}` : `${c.mentions_latest} 10-K mentions`;
      return `<div class="card">
        <div class="card-top">
          <strong>${esc(c.company)} <span class="mono">(${esc(c.ticker)})</span></strong>
          <span class="pill">${esc(badge)}</span>
        </div>
        <div class="arc">
          <span><b>2022 (${esc(c.mentions_2022)}):</b> ${esc(c.stage_2022)}</span>
          <span><b>2024 (${esc(c.mentions_2024)}):</b> ${esc(c.stage_2024)}</span>
          <span><b>${esc(c.latest_10k_year || '2026')} (${esc(c.mentions_latest)}):</b> ${esc(c.stage_2026)}</span>
        </div>
        <div class="build"><b>What they proved:</b> ${esc(c.signature_build)}</div>
        <div class="steal"><b>40–500 person version:</b> ${esc(c.steal_this)}</div>
      </div>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Zavient Executive Playbook — ${esc(ind.industry)} (Nov 2026)</title>
<style>
  @page { size: letter; margin: 0.5in; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 11.5px; line-height: 1.45; background: #fff; }
  .sheet { max-width: 7.5in; margin: 0 auto; padding: 14px 4px; }
  .bar { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d4ed8; padding-bottom: 8px; margin-bottom: 12px; }
  .brand { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; }
  .brand em { color: #1d4ed8; font-style: normal; }
  .meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #475569; text-transform: uppercase; letter-spacing: 0.05em; }
  h1 { font-size: 20px; margin: 0 0 6px; line-height: 1.2; color: #0f172a; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #1d4ed8; margin: 14px 0 6px; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
  .lead { background: #eff6ff; border-left: 3px solid #1d4ed8; padding: 9px 12px; border-radius: 0 6px 6px 0; margin: 8px 0 12px; font-size: 11.5px; }
  .lead p { margin: 0 0 5px; }
  .lead p:last-child { margin: 0; }
  .cards { display: grid; grid-template-columns: 1fr; gap: 9px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; page-break-inside: avoid; }
  .card-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 5px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; color: #475569; }
  .pill { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; font-weight: 700; color: #1d4ed8; background: #fff; border: 1px solid #cbd5e1; padding: 2px 7px; border-radius: 999px; }
  .arc { display: flex; flex-direction: column; gap: 2px; font-size: 10.5px; color: #334155; margin-bottom: 6px; }
  .build { font-size: 11px; margin-bottom: 5px; }
  .steal { font-size: 11px; background: #fff; border-left: 3px solid #1d4ed8; padding: 5px 8px; border-radius: 0 4px 4px 0; }
  .page-break { page-break-before: always; padding-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 10.5px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 700; color: #0f172a; }
  .peer-box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; margin: 10px 0; }
  .cta { background: #0f172a; color: #fff; border-radius: 8px; padding: 12px 14px; margin-top: 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .cta strong { font-size: 13px; display: block; margin-bottom: 3px; }
  .cta span { font-size: 10.5px; color: #cbd5e1; }
  .cta-link { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; background: #1d4ed8; color: #fff; padding: 6px 10px; border-radius: 6px; text-decoration: none; white-space: nowrap; }
  .foot { margin-top: 10px; font-size: 9.5px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 6px; }
  .noprint { background: #1d4ed8; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; font-weight: 700; cursor: pointer; margin-bottom: 12px; }
  @media print { .noprint { display: none; } .sheet { padding: 0; } }
</style>
</head>
<body>
<div class="sheet">
  <button class="noprint" onclick="window.print()">Print or Save as PDF</button>
  <div class="bar">
    <div class="brand">Zavient<em>.</em></div>
    <div class="meta">Board-Ready AI Playbook · ${esc(ind.industry)} · Dec 2026</div>
  </div>
  <h1>${esc(ind.industry)}: What the Smartest Builders Proved — and the 40–500 Person Playbook</h1>
  <div class="lead">
    <p><b>How leaders evolved (2022–2026):</b> ${esc(ind.industry_arc)}</p>
    <p><b>Right-sized for 40–500 people:</b> ${esc(ind.mid_market_takeaway)}</p>
  </div>

  <h2>1 · Three Named Leaders (SEC 10-K Arc + Live Nov 2026 Builds)</h2>
  <div class="cards">${companiesHtml}</div>

  <div class="page-break"></div>
  <div class="bar">
    <div class="brand">Zavient<em>.</em></div>
    <div class="meta">Page 2 · Mid-Market Peer Proof &amp; Data Isolation</div>
  </div>

  <h2>2 · Why Mid-Market Firms Can Run This Playbook Without an AI Department</h2>
  <div class="peer-box">
    <p style="margin:0 0 6px;"><b>You do not need 36 engineers to copy what the giants proved.</b> Fortune 500 leaders act as the $100M R&amp;D lab that validates which workflows actually pay back. In Zavient's November 2026 audit of 2,046 US AI roles, <b>455 roles (22.2%) are already at 40–500 person companies</b> (median pay $183K) shipping focused workflows—such as clinical record extraction (47 staff), construction project risk analytics (83 staff), automated revenue accounting agents (270 staff), and internal agent platforms (286 staff).</p>
    <p style="margin:0;"><b>Rule of thumb for 40–500 staff:</b> Pick one frequent workflow with a named human reviewer, run a 30-day blind benchmark on your own historical files, and deploy inside your existing cloud boundary.</p>
  </div>

  <h2>3 · Where Your AI Data Runs (HIPAA &amp; Privilege Isolation Matrix)</h2>
  <table>
    <thead><tr><th>Deployment Tier</th><th>Models Hosted</th><th>HIPAA, Privacy &amp; Best Fit</th></tr></thead>
    <tbody>
      <tr><td><b>AWS Bedrock</b><br/>(Isolated Cloud)</td><td>Claude, Llama, Amazon Nova, Mistral <i>(no OpenAI ChatGPT/GPT)</i></td><td>HIPAA-eligible under AWS BAA. Zero prompt logging by default, zero training, completely isolated from Anthropic.</td></tr>
      <tr><td><b>Microsoft Azure AI Foundry</b><br/>(Isolated Cloud)</td><td>OpenAI GPT &amp; ChatGPT models</td><td>HIPAA-eligible under Microsoft BAA. Zero training, zero contact with OpenAI, native to your existing Microsoft 365/Azure stack.</td></tr>
      <tr><td><b>Google Cloud Vertex AI</b><br/>(Isolated Cloud)</td><td>Gemini &amp; Claude</td><td>HIPAA-eligible under Google Cloud BAA. Zero training. Best only if you already run GCP so IT avoids managing a third cloud.</td></tr>
      <tr><td><b>Frontier Lab APIs</b></td><td>Direct Anthropic, OpenAI, Gemini</td><td>Zero training on commercial plans; fastest new releases, but prompts leave your cloud tenant (HIPAA enterprise-only).</td></tr>
      <tr><td><b>On-Premise GPUs</b></td><td>Self-hosted Llama, Qwen, Mistral</td><td>Full physical isolation; reserve only for air-gapped, classified or defense-restricted work due to hardware and MLOps cost.</td></tr>
    </tbody>
  </table>

  <div class="cta">
    <div>
      <strong>Want the 30-day version of this playbook for your company?</strong>
      <span>Free 30-minute diagnostic with Russell Miller (CEO of Zavient — MIT math, 20 yrs ML &amp; operations). Leave with your top workflow, hosting setup, and a before-and-after measure.</span>
    </div>
    <a class="cta-link" href="https://zavient.com/#diagnostic">zavient.com/#diagnostic</a>
  </div>
  <div class="foot">
    <span>Source: Zavient AI Index (Nov/Dec 2026) · 2,046 US AI job ads + 63 SEC Form 10-K filings</span>
    <span>zavient.com/ai-index.html · hello@zavient.com</span>
  </div>
</div>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=920,height=1040');
    if (!win) {
      alert('Please allow pop-ups to open the 2-page printable Board PDF.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  // Optional soft email alert form (wired to existing /api/lead endpoint; never gates content)
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('.playbook-alert-form');
    if (!form) return;
    e.preventDefault();
    const emailInput = form.querySelector('input[type="email"]');
    const status = form.querySelector('.playbook-alert-status');
    const btn = form.querySelector('button[type="submit"]');
    const email = (emailInput?.value || '').trim();
    if (!email) return;
    if (btn) btn.disabled = true;
    if (status) status.textContent = 'Sending...';
    try {
      const res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          source: 'playbook-monthly-alert',
          industry: form.dataset.industry || 'All Industries',
          page: location.pathname,
          notes: `Requested monthly ${form.dataset.industry || 'AI Index'} 2-page playbook alert`,
        }),
      });
      if (res.ok) {
        if (status) status.textContent = 'Subscribed. We will email you the next monthly drop.';
        if (emailInput) emailInput.value = '';
      } else {
        if (status) status.textContent = 'Could not save right now. Email hello@zavient.com directly.';
      }
    } catch {
      if (status) status.textContent = 'Could not save right now. Email hello@zavient.com directly.';
    } finally {
      if (btn) btn.disabled = false;
    }
  });
})();
