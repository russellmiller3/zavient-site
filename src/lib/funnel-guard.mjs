// Consulting-site Funnel Guard (4 Dec 2026).
// Russell's rule: the purpose of zavient.com is winning paid AI work. Every page must pass the Funnel Test
// (up-funnel authority or down-funnel conversion) and must never act as an unpaid G2/Capterra catalog promoting
// turnkey SaaS substitutes that send buyers off-site.
//
// Three-category software boundary:
// 1. Systems of Record & Cloud/LLM Infrastructure (ALLIES — allowed): NetSuite, Salesforce, QuickBooks, Xero,
//    HubSpot, Snowflake, Postgres, Microsoft 365/Excel, SharePoint, SAP, Oracle, Workday, Epic, Procore, AWS, GCP,
//    Azure, OpenAI, Anthropic. Clients already own these and hire Zavient to wire AI into them.
// 2. Turnkey SaaS Substitutes (BOUNDARY ONLY — never promoted or cataloged): AP suites, close suites, legal AI
//    suites, compliance automation suites, family-office suites, etc. Never open a verdict with "Buy [SaaS]" and
//    never build multi-vendor pricing/quote catalogs linking out to substitute pricing/demo pages.
// 3. Rival Consulting Firms: already blocked by src/lib/rival-firms.mjs.
//
// Enforcement:
// - Any new page, any templateVersion >= 2 page, or any clean existing page FAILS check-page.mjs and tests if it
//   breaks any rule below.
// - Legacy v1 pages written before 4 Dec 2026 that still carry SaaS catalogs are listed in LEGACY_FUNNEL_REMEDIATION
//   and emit a warning until rewritten. That list only shrinks: remove a slug once cleaned; never add one.

export const INFRA_AND_SOR_HOSTS = new Set([
  'zavient.com',
  'aws.amazon.com',
  'cloud.google.com',
  'azure.microsoft.com',
  'learn.microsoft.com',
  'microsoft.com',
  'openai.com',
  'anthropic.com',
  'claude.com',
  'claude.ai',
  'netsuite.com',
  'oracle.com',
  'salesforce.com',
  'quickbooks.intuit.com',
  'intuit.com',
  'xero.com',
  'central.xero.com',
  'hubspot.com',
  'snowflake.com',
  'postgresql.org',
  'databricks.com',
  'sap.com',
  'workday.com',
  'procore.com',
  'epic.com',
  'slack.com',
  'github.com',
  'huggingface.co',
]);

// Named turnkey SaaS substitutes that should never be pitched as a "Default Pick / Buy X" in a verdict or summary.
export const SAAS_SUBSTITUTE_VERDICT_RE = /\b(?:default pick[^.\n]{0,60}(?:buy|start with)|(?:buy|pick|start with|switch to|use)\s+(?:an?\s+)?(?:[a-z]{2,8}\s+)?(?:suite|platform|tool|software)\s+(?:such as|like)\s+[A-Z]|(?:buy|start with|try|pick)\s+(?:Ramp|BILL|Tipalti|Stampli|AvidXchange|Coupa|Medius|Basware|Vic\.ai|FloQast|BlackLine|Numeric|Addepar|Vanta|Drata|Harvey|Spellbook|CoCounsel|Rossum|Nanonets|Docsumo)\b)/i;

const PRICING_URL_RE = /\/(?:pricing|plans|request-demo|book-demo|demo|free-trial)(?:\/|\?|$|#)/i;
const QUOTE_ROW_RE = /\b(?:quote only|demo only|not published|by quote|custom quote|contact sales|pricing not published)\b/i;

// Legacy v1 pages (created before 4 Dec 2026) that still carry multi-vendor SaaS pricing catalogs or buy-SaaS verdicts.
// This list ONLY shrinks as pages are redesigned to Zavient v2. Never add a new slug here.
export const LEGACY_FUNNEL_REMEDIATION = new Set([
  'account-reconciliation-automation',
  'accounting-firms',
  'ai-automation-consulting',
  'ai-cash-flow-forecasting',
  'ai-claims-processing',
  'ai-collections',
  'ai-construction-estimating',
  'ai-contract-review',
  'ai-credit-memo-spreading',
  'ai-credit-scoring',
  'ai-demand-forecasting',
  'ai-due-diligence',
  'ai-inventory-management',
  'ai-invoice-processing',
  'ai-loan-review',
  'ai-post-merger-integration',
  'ai-predictive-maintenance',
  'ai-procurement',
  'ai-production-scheduling',
  'ai-roi-calculator',
  'chatgpt-plus-vs-business-vs-enterprise',
  'construction',
  'custom-ai-solutions',
  'data-analytics-consulting',
  'family-office-accounting',
  'family-office-reporting',
  'family-office-software',
  'fine-tuning-vs-rag',
  'insurance',
  'insurance-agencies',
  'law-firms',
  'llm-evaluation',
  'manufacturing',
  'operational-due-diligence',
  'professional-services',
  'rpa-vs-agentic-automation',
  'supply-chain-logistics',
  'wealth-management',
  'zapier-vs-make-vs-workato',
]);

function hostOf(url) {
  if (!url || String(url).startsWith('/')) return 'zavient.com';
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function isAllyHost(url) {
  const h = hostOf(url);
  if (!h) return false;
  if (INFRA_AND_SOR_HOSTS.has(h)) return true;
  for (const ally of INFRA_AND_SOR_HOSTS) {
    if (h.endsWith(`.${ally}`)) return true;
  }
  return false;
}

export function isSubstitutePricingUrl(url) {
  if (!url || isAllyHost(url)) return false;
  return PRICING_URL_RE.test(String(url));
}

function rowText(row) {
  if (Array.isArray(row)) return row.join(' ');
  if (row && typeof row === 'object') return [row.name, ...(row.cells || [])].filter(Boolean).join(' ');
  return String(row || '');
}

/**
 * Pure Funnel Test check on a single page object.
 * Returns array of problem strings (empty array = passes Funnel Guard).
 */
export function rawFunnelProblems(d) {
  const out = [];
  if (!d || typeof d !== 'object') return out;

  // F1: Never open a verdict or summary telling buyers to go buy a turnkey SaaS substitute.
  for (const [i, b] of (d.verdict || []).entries()) {
    const m = String(b).match(SAAS_SUBSTITUTE_VERDICT_RE);
    if (m) out.push(`verdict[${i + 1}] promotes a SaaS substitute ("${m[0]}"): reframe around the buyer's problem and where custom AI / Zavient pays back`);
  }
  if (d.summary) {
    const m = String(d.summary).match(SAAS_SUBSTITUTE_VERDICT_RE);
    if (m) out.push(`summary promotes a SaaS substitute ("${m[0]}"): keep turnkey SaaS to a 1-sentence boundary, never a recommendation`);
  }

  // F2: Never put outbound SaaS substitute pricing/demo links directly inside page tables or resources.
  const tablePricingLinks = [];
  for (const t of d.tables || []) {
    for (const r of t.rows || []) {
      if (isSubstitutePricingUrl(r.url)) tablePricingLinks.push(`${r.name || 'row'} (${r.url})`);
    }
  }
  for (const r of d.resources || []) {
    if (isSubstitutePricingUrl(r.url)) tablePricingLinks.push(`${r.name || 'resource'} (${r.url})`);
  }
  if (tablePricingLinks.length > 0) {
    out.push(`links directly to ${tablePricingLinks.length} SaaS substitute pricing/demo page(s) in tables/resources (e.g. ${tablePricingLinks[0]}): remove shopping links so visitors stay in Zavient's funnel`);
  }

  // F3: No G2/Capterra multi-vendor SaaS pricing catalogs (3+ quote-only rows OR 3+ substitute pricing URLs in sources).
  const quoteRows = [];
  for (const r of d.ownData?.rows || []) {
    if (QUOTE_ROW_RE.test(rowText(r))) quoteRows.push(rowText(r).slice(0, 50));
  }
  for (const t of d.tables || []) {
    for (const r of t.rows || []) {
      if (QUOTE_ROW_RE.test(rowText(r))) quoteRows.push(rowText(r).slice(0, 50));
    }
  }
  if (quoteRows.length >= 3) {
    out.push(`contains a ${quoteRows.length}-row "quote/demo only" SaaS catalog: replace with failure modes, ERP integration architecture, or Zavient benchmark proof`);
  }

  const subPricingSources = (d.sources || []).filter((s) => isSubstitutePricingUrl(s.url));
  if (subPricingSources.length >= 3) {
    out.push(`cites ${subPricingSources.length} SaaS substitute pricing/demo pages in sources (e.g. ${subPricingSources[0].name}): stop building unpaid vendor price catalogs`);
  }

  return out;
}

/**
 * Splits Funnel Guard findings into blocking `fail` vs legacy `warn`.
 * - New pages, templateVersion >= 2 pages, and any clean page not in LEGACY_FUNNEL_REMEDIATION -> FAIL.
 * - Legacy v1 pages still on LEGACY_FUNNEL_REMEDIATION -> WARN (until cleaned and removed from the set).
 */
export function funnelProblems(d, slug = '') {
  const problems = rawFunnelProblems(d);
  if (problems.length === 0) return { fail: [], warn: [] };
  const isLegacyExempt = Number(d.templateVersion || 0) < 2 && slug && LEGACY_FUNNEL_REMEDIATION.has(slug);
  return isLegacyExempt ? { fail: [], warn: problems } : { fail: problems, warn: [] };
}
