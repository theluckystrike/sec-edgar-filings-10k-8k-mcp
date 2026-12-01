// Core SEC EDGAR API client and domain logic for sec-edgar-filings-10k-8k-mcp.
// Uses official free data.sec.gov and www.sec.gov public JSON/XML endpoints (no API key required).
import type { FetchText } from './types.js';

export const REPO = 'sec-edgar-filings-10k-8k-mcp';
export const SITE = 'https://www.mcpstamp.com';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';
export const BUNDLE_URL = 'https://mcp.zovo.one/buy/bundle?src=sec-edgar';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/?src=sec-edgar';
export const UTM = 'utm_source=mcp&utm_medium=worker&utm_campaign=sec-edgar-filings-10k-8k-mcp';

const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
const SUBMISSIONS_BASE = 'https://data.sec.gov/submissions';
const XBRL_CONCEPT_BASE = 'https://data.sec.gov/api/xbrl/companyconcept';
const ARCHIVES_BASE = 'https://www.sec.gov/Archives/edgar/data';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

export interface TickerEntry {
  cik: string;
  cikNumber: number;
  ticker: string;
  title: string;
}

const ITEM_8K_DESCRIPTIONS: Record<string, string> = {
  '1.01': 'Entry into a Material Definitive Agreement',
  '1.02': 'Termination of a Material Definitive Agreement',
  '1.03': 'Bankruptcy or Receivership',
  '1.04': 'Mine Safety Disclosures',
  '1.05': 'Material Cybersecurity Incidents',
  '2.01': 'Completion of Acquisition or Disposition of Assets',
  '2.02': 'Results of Operations and Financial Condition',
  '2.03': 'Creation of a Direct Financial Obligation',
  '2.04': 'Triggering Events That Accelerate a Direct Financial Obligation',
  '2.05': 'Costs Associated with Exit or Disposal Activities',
  '2.06': 'Material Impairments',
  '3.01': 'Notice of Delisting or Failure to Satisfy a Listing Rule',
  '3.02': 'Unregistered Sales of Equity Securities',
  '3.03': 'Material Modification to Rights of Security Holders',
  '4.01': "Changes in Registrant's Certifying Accountant",
  '4.02': 'Non-Reliance on Previously Issued Financial Statements',
  '5.01': 'Changes in Control of Registrant',
  '5.02': 'Departure/Election of Directors or Principal Officers',
  '5.03': 'Amendments to Articles of Incorporation or Bylaws',
  '5.04': 'Temporary Suspension of Trading Under Employee Benefit Plans',
  '5.05': 'Amendments to Code of Ethics',
  '5.07': 'Submission of Matters to a Vote of Security Holders',
  '5.08': 'Shareholder Director Nominations',
  '7.01': 'Regulation FD Disclosure',
  '8.01': 'Other Events',
  '9.01': 'Financial Statements and Exhibits',
};

const FORM4_TX_CODES: Record<string, string> = {
  P: 'Open market purchase',
  S: 'Open market sale',
  A: 'Grant or award',
  D: 'Disposition to issuer',
  F: 'Payment of exercise price or tax withholding',
  I: 'Discretionary transaction',
  M: 'Exercise or conversion of derivative',
  C: 'Conversion of derivative',
  E: 'Expiration of short derivative',
  H: 'Expiration of long derivative',
  O: 'Exercise of out-of-the-money derivative',
  X: 'Exercise of in-the-money derivative',
  G: 'Bona fide gift',
  L: 'Small acquisition',
  W: 'Acquisition or disposition by will or descent',
  Z: 'Deposit into or withdrawal from voting trust',
  J: 'Other acquisition or disposition',
  K: 'Equity swap or similar transaction',
  U: 'Disposition pursuant to tender of shares',
};

const METRIC_TAG_MAP: Record<string, { label: string; tags: string[]; unit: 'USD' | 'USD/shares' }> = {
  revenue: {
    label: 'Revenue',
    tags: [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'Revenues',
      'SalesRevenueNet',
      'RevenueFromContractWithCustomerIncludingAssessedTax',
    ],
    unit: 'USD',
  },
  net_income: {
    label: 'Net Income',
    tags: ['NetIncomeLoss', 'ProfitLoss'],
    unit: 'USD',
  },
  operating_income: {
    label: 'Operating Income',
    tags: ['OperatingIncomeLoss'],
    unit: 'USD',
  },
  assets: {
    label: 'Total Assets',
    tags: ['Assets'],
    unit: 'USD',
  },
  liabilities: {
    label: 'Total Liabilities',
    tags: ['Liabilities'],
    unit: 'USD',
  },
  cash: {
    label: 'Cash and Cash Equivalents',
    tags: [
      'CashAndCashEquivalentsAtCarryingValue',
      'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents',
    ],
    unit: 'USD',
  },
  stockholders_equity: {
    label: 'Stockholders Equity',
    tags: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
    unit: 'USD',
  },
  eps_diluted: {
    label: 'Diluted EPS',
    tags: ['EarningsPerShareDiluted'],
    unit: 'USD/shares',
  },
};

export function padCik(raw: string | number): string {
  const digits = String(raw).replace(/^CIK/i, '').replace(/\D/g, '');
  if (!digits || digits.length > 10) {
    throw new InputError(`Invalid CIK "${raw}". Provide a 1 to 10 digit SEC CIK number (e.g. "0000320193" or "320193").`);
  }
  return digits.padStart(10, '0');
}

export function formatUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'N/A';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

async function fetchJson<T>(fetchText: FetchText, url: string, cacheTtl = 300): Promise<T> {
  const text = await fetchText(url, { cacheTtl });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON returned by SEC EDGAR for ${url}`);
  }
}

async function loadTickers(fetchText: FetchText): Promise<TickerEntry[]> {
  const raw = await fetchJson<Record<string, { cik_str: number; ticker: string; title: string }>>(
    fetchText,
    TICKERS_URL,
    21600
  );
  const out: TickerEntry[] = [];
  for (const v of Object.values(raw)) {
    if (!v || typeof v.cik_str !== 'number') continue;
    out.push({
      cik: String(v.cik_str).padStart(10, '0'),
      cikNumber: v.cik_str,
      ticker: String(v.ticker ?? '').toUpperCase(),
      title: String(v.title ?? ''),
    });
  }
  return out;
}

export async function resolveCompanyCik(
  fetchText: FetchText,
  input: { ticker?: string; cik?: string; company?: string }
): Promise<{ cik: string; ticker?: string; title?: string }> {
  if (input.cik && input.cik.trim()) {
    return { cik: padCik(input.cik.trim()) };
  }
  const tickerQuery = input.ticker?.trim().toUpperCase();
  const nameQuery = input.company?.trim();
  if (!tickerQuery && !nameQuery) {
    throw new InputError('Provide either a ticker symbol (e.g. "AAPL") or a SEC CIK (e.g. "0000320193").');
  }
  const tickers = await loadTickers(fetchText);
  if (tickerQuery) {
    const exact = tickers.find((t) => t.ticker === tickerQuery);
    if (exact) return { cik: exact.cik, ticker: exact.ticker, title: exact.title };
    // Try hyphen/dot normalization (e.g., BRK.B -> BRK-B)
    const alt = tickerQuery.replace(/\./g, '-');
    const normalized = tickers.find((t) => t.ticker === alt);
    if (normalized) return { cik: normalized.cik, ticker: normalized.ticker, title: normalized.title };
    throw new InputError(`Ticker "${tickerQuery}" was not found in SEC EDGAR company_tickers.json. Try passing a 10-digit CIK or searching by company name.`);
  }
  const lower = nameQuery!.toLowerCase();
  const exactName = tickers.find((t) => t.title.toLowerCase() === lower);
  if (exactName) return { cik: exactName.cik, ticker: exactName.ticker, title: exactName.title };
  const prefix = tickers.find((t) => t.title.toLowerCase().startsWith(lower));
  if (prefix) return { cik: prefix.cik, ticker: prefix.ticker, title: prefix.title };
  const partial = tickers.find((t) => t.title.toLowerCase().includes(lower));
  if (partial) return { cik: partial.cik, ticker: partial.ticker, title: partial.title };
  throw new InputError(`No SEC EDGAR company matched "${nameQuery}".`);
}

interface SubmissionsResponse {
  cik: string;
  entityType?: string;
  sic?: string;
  sicDescription?: string;
  name?: string;
  tickers?: string[];
  exchanges?: string[];
  ein?: string;
  category?: string;
  fiscalYearEnd?: string;
  stateOfIncorporation?: string;
  addresses?: {
    business?: Record<string, string | null>;
    mailing?: Record<string, string | null>;
  };
  filings?: {
    recent?: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      acceptanceDateTime?: string[];
      form: string[];
      size?: number[];
      isXBRL?: number[];
      isInlineXBRL?: number[];
      primaryDocument: string[];
      primaryDocDescription?: string[];
      items?: (string[] | string)[];
    };
  };
}

function buildFilingUrl(cik10: string, accessionNumber: string, primaryDocument: string): string {
  const cikNum = Number(cik10);
  const accNoDash = accessionNumber.replace(/-/g, '');
  const cleanDoc = primaryDocument.replace(/^[^/]+\//, '');
  return `${ARCHIVES_BASE}/${cikNum}/${accNoDash}/${cleanDoc}`;
}

function buildIndexUrl(cik10: string, accessionNumber: string): string {
  const cikNum = Number(cik10);
  const accNoDash = accessionNumber.replace(/-/g, '');
  return `${ARCHIVES_BASE}/${cikNum}/${accNoDash}/${accessionNumber}-index.htm`;
}

function decodeItems(rawItems: string[] | string | undefined): Array<{ code: string; description: string }> {
  if (!rawItems) return [];
  const arr = Array.isArray(rawItems)
    ? rawItems
    : rawItems
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  return arr.map((code) => ({
    code,
    description: ITEM_8K_DESCRIPTIONS[code] ?? 'Other SEC 8-K Item',
  }));
}

// 1. Search SEC EDGAR companies
export async function secCompanySearch(
  fetchText: FetchText,
  args: { query: string; limit?: number; include_profile?: boolean }
) {
  const q = args.query?.trim();
  if (!q) throw new InputError('query is required (ticker, company name, or CIK).');
  const limit = Math.min(25, Math.max(1, args.limit ?? 10));
  const includeProfile = args.include_profile ?? true;

  const tickers = await loadTickers(fetchText);
  const upper = q.toUpperCase();
  const lower = q.toLowerCase();
  const digitsOnly = /^\d+$/.test(q.replace(/^CIK/i, ''));
  const paddedQuery = digitsOnly && q.replace(/^CIK/i, '').length <= 10 ? padCik(q) : null;

  const scored: Array<{ entry: TickerEntry; score: number }> = [];
  for (const entry of tickers) {
    let score = 0;
    if (paddedQuery && entry.cik === paddedQuery) score = 100;
    else if (entry.ticker === upper || entry.ticker === upper.replace(/\./g, '-')) score = 95;
    else if (entry.ticker.startsWith(upper) && upper.length >= 2) score = 75;
    else if (entry.title.toLowerCase() === lower) score = 90;
    else if (entry.title.toLowerCase().startsWith(lower)) score = 70;
    else if (entry.title.toLowerCase().includes(lower)) score = 50;
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
  const matches = scored.slice(0, limit).map((s) => ({
    cik: s.entry.cik,
    ticker: s.entry.ticker,
    name: s.entry.title,
    edgarUrl: `https://www.sec.gov/edgar/browse/?CIK=${s.entry.cik}`,
  }));

  let topProfile: Record<string, unknown> | null = null;
  if (includeProfile && matches.length > 0) {
    try {
      const sub = await fetchJson<SubmissionsResponse>(
        fetchText,
        `${SUBMISSIONS_BASE}/CIK${matches[0].cik}.json`,
        300
      );
      const biz = sub.addresses?.business;
      topProfile = {
        cik: padCik(sub.cik),
        name: sub.name ?? matches[0].name,
        tickers: sub.tickers ?? [matches[0].ticker],
        exchanges: sub.exchanges ?? [],
        sic: sub.sic ?? null,
        industry: sub.sicDescription ?? null,
        category: sub.category ?? null,
        fiscalYearEnd: sub.fiscalYearEnd ?? null,
        stateOfIncorporation: sub.stateOfIncorporation ?? null,
        ein: sub.ein ?? null,
        businessAddress: biz
          ? [biz.street1, biz.city, biz.stateOrCountry, biz.zipCode].filter(Boolean).join(', ')
          : null,
      };
    } catch {
      topProfile = null;
    }
  }

  const summary =
    matches.length === 0
      ? `No SEC EDGAR companies matched "${q}".`
      : `Found ${scored.length} SEC EDGAR match(es) for "${q}" (showing ${matches.length}). Top match: ${matches[0].name} (${matches[0].ticker}, CIK ${matches[0].cik}).`;

  return {
    summary,
    query: q,
    totalMatches: scored.length,
    matches,
    topProfile,
    source: 'https://www.sec.gov/files/company_tickers.json',
  };
}

// 2. Get SEC company filings (10-K, 10-Q, 8-K, DEF 14A, S-1, etc.)
export async function secCompanyFilings(
  fetchText: FetchText,
  args: {
    ticker?: string;
    cik?: string;
    forms?: string[];
    start_date?: string;
    end_date?: string;
    limit?: number;
  }
) {
  const resolved = await resolveCompanyCik(fetchText, { ticker: args.ticker, cik: args.cik });
  const limit = Math.min(50, Math.max(1, args.limit ?? 15));
  const formsFilter =
    args.forms && args.forms.length > 0
      ? new Set(args.forms.map((f) => f.trim().toUpperCase()).filter(Boolean))
      : null;

  const url = `${SUBMISSIONS_BASE}/CIK${resolved.cik}.json`;
  const sub = await fetchJson<SubmissionsResponse>(fetchText, url, 300);
  const recent = sub.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) {
    throw new Error(`No recent filings array returned for CIK ${resolved.cik}`);
  }

  const filings: Array<Record<string, unknown>> = [];
  const total = recent.form.length;
  for (let i = 0; i < total && filings.length < limit; i++) {
    const form = String(recent.form[i] ?? '').toUpperCase();
    const filingDate = String(recent.filingDate?.[i] ?? '');
    if (formsFilter && !formsFilter.has(form)) continue;
    if (args.start_date && filingDate < args.start_date) continue;
    if (args.end_date && filingDate > args.end_date) continue;

    const accessionNumber = String(recent.accessionNumber?.[i] ?? '');
    const primaryDocument = String(recent.primaryDocument?.[i] ?? '');
    const items = decodeItems(recent.items?.[i]);

    filings.push({
      form,
      filingDate,
      reportDate: recent.reportDate?.[i] || null,
      accessionNumber,
      primaryDocument,
      description: recent.primaryDocDescription?.[i] || null,
      items: items.length > 0 ? items : undefined,
      sizeBytes: recent.size?.[i] ?? null,
      isXBRL: Boolean(recent.isXBRL?.[i] || recent.isInlineXBRL?.[i]),
      filingUrl: primaryDocument ? buildFilingUrl(resolved.cik, accessionNumber, primaryDocument) : null,
      indexUrl: buildIndexUrl(resolved.cik, accessionNumber),
    });
  }

  const companyName = sub.name ?? resolved.title ?? `CIK ${resolved.cik}`;
  const tickerList = sub.tickers && sub.tickers.length > 0 ? sub.tickers : resolved.ticker ? [resolved.ticker] : [];
  const formLabel = formsFilter ? Array.from(formsFilter).join(', ') : 'all forms';
  const summary =
    filings.length === 0
      ? `No SEC filings found for ${companyName} (CIK ${resolved.cik}) matching ${formLabel}.`
      : `Retrieved ${filings.length} recent SEC filing(s) (${formLabel}) for ${companyName} (${tickerList.join(', ') || resolved.cik}). Most recent: ${filings[0].form} filed ${filings[0].filingDate}.`;

  return {
    summary,
    company: {
      cik: resolved.cik,
      name: companyName,
      tickers: tickerList,
      exchanges: sub.exchanges ?? [],
      sic: sub.sic ?? null,
      industry: sub.sicDescription ?? null,
      category: sub.category ?? null,
      fiscalYearEnd: sub.fiscalYearEnd ?? null,
    },
    filters: {
      forms: formsFilter ? Array.from(formsFilter) : null,
      startDate: args.start_date ?? null,
      endDate: args.end_date ?? null,
      limit,
    },
    count: filings.length,
    filings,
    source: url,
  };
}

// Lightweight Form 4 XML parser (no external dependencies)
function extractTag(xml: string, tag: string): string | null {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (!m) return null;
  const inner = m[1].replace(/<value[^>]*>([\s\S]*?)<\/value>/i, '$1').replace(/<[^>]+>/g, '').trim();
  return inner || null;
}

export function parseForm4Xml(xml: string) {
  const ownerName = extractTag(xml, 'rptOwnerName');
  const officerTitle = extractTag(xml, 'officerTitle');
  const isDirector = extractTag(xml, 'isDirector') === '1' || extractTag(xml, 'isDirector')?.toLowerCase() === 'true';
  const isOfficer = extractTag(xml, 'isOfficer') === '1' || extractTag(xml, 'isOfficer')?.toLowerCase() === 'true';
  const isTenPercentOwner =
    extractTag(xml, 'isTenPercentOwner') === '1' ||
    extractTag(xml, 'isTenPercentOwner')?.toLowerCase() === 'true';

  const roles: string[] = [];
  if (officerTitle) roles.push(officerTitle);
  else if (isOfficer) roles.push('Officer');
  if (isDirector) roles.push('Director');
  if (isTenPercentOwner) roles.push('10% Owner');

  const transactions: Array<Record<string, unknown>> = [];
  const txRegex = /<nonDerivativeTransaction\b[^>]*>([\s\S]*?)<\/nonDerivativeTransaction>/gi;
  let match: RegExpExecArray | null;
  while ((match = txRegex.exec(xml)) !== null) {
    const block = match[1];
    const securityTitle = extractTag(block, 'securityTitle');
    const txDate = extractTag(block, 'transactionDate');
    const txCode = extractTag(block, 'transactionCode')?.toUpperCase() ?? null;
    const sharesRaw = extractTag(block, 'transactionShares');
    const priceRaw = extractTag(block, 'transactionPricePerShare');
    const acqDisp = extractTag(block, 'transactionAcquiredDisposedCode')?.toUpperCase() ?? null;
    const sharesAfterRaw = extractTag(block, 'sharesOwnedFollowingTransaction');

    const shares = sharesRaw ? Number(sharesRaw) : null;
    const price = priceRaw ? Number(priceRaw) : null;
    const totalValue =
      shares !== null && price !== null && Number.isFinite(shares) && Number.isFinite(price)
        ? Math.round(shares * price * 100) / 100
        : null;

    transactions.push({
      securityTitle,
      transactionDate: txDate,
      code: txCode,
      codeDescription: txCode ? FORM4_TX_CODES[txCode] ?? txCode : null,
      acquiredOrDisposed: acqDisp === 'A' ? 'Acquired' : acqDisp === 'D' ? 'Disposed' : acqDisp,
      shares: shares !== null && Number.isFinite(shares) ? shares : null,
      pricePerShare: price !== null && Number.isFinite(price) ? price : null,
      totalValueUsd: totalValue,
      sharesOwnedFollowing: sharesAfterRaw && Number.isFinite(Number(sharesAfterRaw)) ? Number(sharesAfterRaw) : null,
    });
  }

  return {
    reportingOwner: ownerName,
    roles,
    transactions,
  };
}

// 3. Get Form 4 insider trading filings
export async function secInsiderTrades(
  fetchText: FetchText,
  args: { ticker?: string; cik?: string; limit?: number; parse_xml_count?: number }
) {
  const resolved = await resolveCompanyCik(fetchText, { ticker: args.ticker, cik: args.cik });
  const limit = Math.min(25, Math.max(1, args.limit ?? 10));
  const parseCount = Math.min(5, Math.max(0, args.parse_xml_count ?? 3));

  const url = `${SUBMISSIONS_BASE}/CIK${resolved.cik}.json`;
  const sub = await fetchJson<SubmissionsResponse>(fetchText, url, 300);
  const recent = sub.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) {
    throw new Error(`No recent filings returned for CIK ${resolved.cik}`);
  }

  const form4s: Array<{
    form: string;
    filingDate: string;
    accessionNumber: string;
    primaryDocument: string;
    xmlUrl: string;
    indexUrl: string;
    parsed?: ReturnType<typeof parseForm4Xml> | null;
  }> = [];

  for (let i = 0; i < recent.form.length && form4s.length < limit; i++) {
    const form = String(recent.form[i] ?? '').toUpperCase();
    if (form !== '4' && form !== '4/A') continue;
    const accessionNumber = String(recent.accessionNumber?.[i] ?? '');
    const primaryDocument = String(recent.primaryDocument?.[i] ?? '');
    form4s.push({
      form,
      filingDate: String(recent.filingDate?.[i] ?? ''),
      accessionNumber,
      primaryDocument,
      xmlUrl: buildFilingUrl(resolved.cik, accessionNumber, primaryDocument),
      indexUrl: buildIndexUrl(resolved.cik, accessionNumber),
    });
  }

  // Parse top N Form 4 XML filings in parallel for rich insider details
  const toParse = form4s.slice(0, parseCount);
  await Promise.all(
    toParse.map(async (f) => {
      try {
        const xml = await fetchText(f.xmlUrl, {
          cacheTtl: 3600,
          accept: 'application/xml,text/xml,text/plain,*/*',
        });
        f.parsed = parseForm4Xml(xml);
      } catch {
        f.parsed = null;
      }
    })
  );

  const companyName = sub.name ?? resolved.title ?? `CIK ${resolved.cik}`;
  const tickerList = sub.tickers && sub.tickers.length > 0 ? sub.tickers : resolved.ticker ? [resolved.ticker] : [];
  const parsedCount = form4s.filter((f) => f.parsed && f.parsed.reportingOwner).length;
  const summary =
    form4s.length === 0
      ? `No recent Form 4 insider trading filings found for ${companyName} (CIK ${resolved.cik}).`
      : `Found ${form4s.length} recent Form 4 insider filing(s) for ${companyName} (${tickerList.join(', ') || resolved.cik}), with ${parsedCount} XML filing(s) parsed for insider names and transactions.`;

  return {
    summary,
    company: {
      cik: resolved.cik,
      name: companyName,
      tickers: tickerList,
    },
    count: form4s.length,
    filings: form4s,
    source: url,
  };
}

interface XbrlUnitEntry {
  end: string;
  start?: string;
  val: number;
  accn: string;
  fy?: number;
  fp?: string;
  form: string;
  filed: string;
  frame?: string;
}

interface XbrlConceptResponse {
  cik: number;
  taxonomy: string;
  tag: string;
  label?: string;
  description?: string;
  entityName?: string;
  units?: Record<string, XbrlUnitEntry[]>;
}

function selectFacts(
  conceptData: XbrlConceptResponse,
  formFilter: '10-K' | '10-Q' | 'all',
  periods: number
): { unit: string; points: Array<Record<string, unknown>> } {
  const units = conceptData.units ?? {};
  const preferredUnits = ['USD', 'USD/shares', 'shares', 'pure'];
  const unitKey = preferredUnits.find((u) => Array.isArray(units[u]) && units[u].length > 0) ?? Object.keys(units)[0];
  if (!unitKey || !units[unitKey]) return { unit: 'unknown', points: [] };

  const entries = units[unitKey].filter((e) => {
    if (formFilter === 'all') return e.form === '10-K' || e.form === '10-Q' || e.form === '20-F';
    return e.form === formFilter;
  });

  // For duration facts in 10-K, prefer full-year spans (~300+ days) to exclude single-quarter rows inside 10-K
  const filtered = entries.filter((e) => {
    if (e.form === '10-K' && e.start && e.end) {
      const days = (Date.parse(e.end) - Date.parse(e.start)) / 86400000;
      if (Number.isFinite(days) && days < 300) return false;
    }
    if (e.form === '10-Q' && e.start && e.end) {
      const days = (Date.parse(e.end) - Date.parse(e.start)) / 86400000;
      // Prefer single quarter (~60-120 days) when available, skip YTD 6m/9m if pure quarterly exists
      if (Number.isFinite(days) && days > 125) return false;
    }
    return true;
  });

  const pool = filtered.length > 0 ? filtered : entries;

  // Deduplicate by (form, end), keeping the most recently filed value
  const byKey = new Map<string, XbrlUnitEntry>();
  for (const e of pool) {
    const key = `${e.form}|${e.end}`;
    const prev = byKey.get(key);
    if (!prev || e.filed > prev.filed) {
      byKey.set(key, e);
    }
  }

  const sorted = Array.from(byKey.values())
    .sort((a, b) => b.end.localeCompare(a.end))
    .slice(0, periods);

  return {
    unit: unitKey,
    points: sorted.map((e) => ({
      endDate: e.end,
      startDate: e.start ?? null,
      value: e.val,
      formatted: unitKey === 'USD' ? formatUsd(e.val) : unitKey === 'USD/shares' ? `$${e.val.toFixed(2)}` : String(e.val),
      fiscalYear: e.fy ?? null,
      fiscalPeriod: e.fp ?? null,
      form: e.form,
      filed: e.filed,
      accessionNumber: e.accn,
    })),
  };
}

async function fetchBestConcept(
  fetchText: FetchText,
  cik10: string,
  tags: string[],
  formFilter: '10-K' | '10-Q' | 'all',
  periods: number
): Promise<{
  tag: string;
  label: string;
  unit: string;
  entityName?: string;
  points: Array<Record<string, unknown>>;
  source: string;
} | null> {
  for (const tag of tags) {
    const url = `${XBRL_CONCEPT_BASE}/CIK${cik10}/us-gaap/${encodeURIComponent(tag)}.json`;
    try {
      const data = await fetchJson<XbrlConceptResponse>(fetchText, url, 1800);
      const selected = selectFacts(data, formFilter, periods);
      if (selected.points.length > 0) {
        return {
          tag,
          label: data.label ?? tag,
          unit: selected.unit,
          entityName: data.entityName,
          points: selected.points,
          source: url,
        };
      }
    } catch {
      // Try next fallback US-GAAP tag
    }
  }
  return null;
}

// 4. Get SEC XBRL financial facts
export async function secXbrlFinancials(
  fetchText: FetchText,
  args: {
    ticker?: string;
    cik?: string;
    metric?:
      | 'summary'
      | 'revenue'
      | 'net_income'
      | 'operating_income'
      | 'assets'
      | 'liabilities'
      | 'cash'
      | 'stockholders_equity'
      | 'eps_diluted';
    concept?: string;
    form?: '10-K' | '10-Q' | 'all';
    periods?: number;
  }
) {
  const resolved = await resolveCompanyCik(fetchText, { ticker: args.ticker, cik: args.cik });
  const formFilter = args.form ?? '10-K';
  const periods = Math.min(20, Math.max(1, args.periods ?? 5));

  // Custom US-GAAP tag mode
  if (args.concept && args.concept.trim()) {
    const tag = args.concept.trim();
    const res = await fetchBestConcept(fetchText, resolved.cik, [tag], formFilter, periods);
    if (!res) {
      throw new InputError(`US-GAAP XBRL concept "${tag}" had no ${formFilter} facts for CIK ${resolved.cik}.`);
    }
    const entity = res.entityName ?? resolved.title ?? `CIK ${resolved.cik}`;
    const latest = res.points[0];
    return {
      summary: `${entity} (${resolved.ticker ?? resolved.cik}) ${res.label} (${formFilter}): latest ${latest.formatted} for period ending ${latest.endDate} (${res.points.length} periods returned).`,
      company: { cik: resolved.cik, name: entity, ticker: resolved.ticker ?? null },
      tag: res.tag,
      label: res.label,
      unit: res.unit,
      form: formFilter,
      periods: res.points,
      source: res.source,
    };
  }

  const metric = args.metric ?? 'summary';
  if (metric !== 'summary') {
    const spec = METRIC_TAG_MAP[metric];
    if (!spec) throw new InputError(`Unsupported metric "${metric}".`);
    const res = await fetchBestConcept(fetchText, resolved.cik, spec.tags, formFilter, periods);
    if (!res) {
      throw new InputError(`No ${formFilter} XBRL data found for ${spec.label} on CIK ${resolved.cik}.`);
    }
    const entity = res.entityName ?? resolved.title ?? `CIK ${resolved.cik}`;
    const latest = res.points[0];
    return {
      summary: `${entity} (${resolved.ticker ?? resolved.cik}) ${spec.label} (${formFilter}): latest ${latest.formatted} for period ending ${latest.endDate} (${res.points.length} periods returned).`,
      company: { cik: resolved.cik, name: entity, ticker: resolved.ticker ?? null },
      metric,
      tag: res.tag,
      label: res.label,
      unit: res.unit,
      form: formFilter,
      periods: res.points,
      source: res.source,
    };
  }

  // Summary mode: fetch core financial statement metrics in parallel
  const keys = ['revenue', 'net_income', 'operating_income', 'assets', 'liabilities', 'cash', 'eps_diluted'] as const;
  const results = await Promise.all(
    keys.map(async (k) => ({
      key: k,
      spec: METRIC_TAG_MAP[k],
      data: await fetchBestConcept(fetchText, resolved.cik, METRIC_TAG_MAP[k].tags, formFilter, periods),
    }))
  );

  let entityName = resolved.title ?? `CIK ${resolved.cik}`;
  const metrics: Record<string, unknown> = {};
  const latestSnapshot: Record<string, unknown> = {};

  for (const r of results) {
    if (r.data?.entityName) entityName = r.data.entityName;
    if (r.data) {
      metrics[r.key] = {
        tag: r.data.tag,
        label: r.spec.label,
        unit: r.data.unit,
        periods: r.data.points,
      };
      latestSnapshot[r.key] = r.data.points[0] ?? null;
    } else {
      metrics[r.key] = null;
      latestSnapshot[r.key] = null;
    }
  }

  const revVal = (latestSnapshot.revenue as any)?.value as number | undefined;
  const niVal = (latestSnapshot.net_income as any)?.value as number | undefined;
  const opVal = (latestSnapshot.operating_income as any)?.value as number | undefined;

  const derivedRatios = {
    netProfitMarginPct:
      typeof revVal === 'number' && typeof niVal === 'number' && revVal !== 0
        ? Math.round((niVal / revVal) * 10000) / 100
        : null,
    operatingMarginPct:
      typeof revVal === 'number' && typeof opVal === 'number' && revVal !== 0
        ? Math.round((opVal / revVal) * 10000) / 100
        : null,
  };

  const revStr = (latestSnapshot.revenue as any)?.formatted ?? 'N/A';
  const niStr = (latestSnapshot.net_income as any)?.formatted ?? 'N/A';
  const assetsStr = (latestSnapshot.assets as any)?.formatted ?? 'N/A';

  return {
    summary: `${entityName} (${resolved.ticker ?? resolved.cik}) SEC XBRL ${formFilter} financials: Revenue ${revStr}, Net Income ${niStr}, Total Assets ${assetsStr}.`,
    company: { cik: resolved.cik, name: entityName, ticker: resolved.ticker ?? null },
    form: formFilter,
    latestSnapshot,
    derivedRatios,
    metrics,
    source: `${XBRL_CONCEPT_BASE}/CIK${resolved.cik}/us-gaap/`,
  };
}

// 5. Compare SEC XBRL financials across 2 to 5 companies
export async function secFilingCompare(
  fetchText: FetchText,
  args: {
    companies: Array<{ ticker?: string; cik?: string }>;
    form?: '10-K' | '10-Q';
  }
) {
  if (!Array.isArray(args.companies) || args.companies.length < 2 || args.companies.length > 5) {
    throw new InputError('Provide between 2 and 5 companies (each with ticker or cik).');
  }
  const formFilter = args.form ?? '10-K';

  const profiles = await Promise.all(
    args.companies.map(async (c) => {
      const fin = await secXbrlFinancials(fetchText, {
        ticker: c.ticker,
        cik: c.cik,
        metric: 'summary',
        form: formFilter,
        periods: 1,
      });
      const snap = fin.latestSnapshot as Record<string, any>;
      return {
        cik: fin.company.cik,
        ticker: fin.company.ticker,
        name: fin.company.name,
        periodEnd: snap.revenue?.endDate ?? snap.net_income?.endDate ?? snap.assets?.endDate ?? null,
        revenue: snap.revenue?.value ?? null,
        revenueFormatted: snap.revenue?.formatted ?? 'N/A',
        netIncome: snap.net_income?.value ?? null,
        netIncomeFormatted: snap.net_income?.formatted ?? 'N/A',
        operatingIncome: snap.operating_income?.value ?? null,
        operatingIncomeFormatted: snap.operating_income?.formatted ?? 'N/A',
        assets: snap.assets?.value ?? null,
        assetsFormatted: snap.assets?.formatted ?? 'N/A',
        cash: snap.cash?.value ?? null,
        cashFormatted: snap.cash?.formatted ?? 'N/A',
        epsDiluted: snap.eps_diluted?.value ?? null,
        netProfitMarginPct: fin.derivedRatios?.netProfitMarginPct ?? null,
        operatingMarginPct: fin.derivedRatios?.operatingMarginPct ?? null,
      };
    })
  );

  const leaderFor = (key: 'revenue' | 'netIncome' | 'assets' | 'netProfitMarginPct') => {
    const valid = profiles.filter((p) => typeof p[key] === 'number');
    if (valid.length === 0) return null;
    valid.sort((a, b) => (b[key] as number) - (a[key] as number));
    return { ticker: valid[0].ticker ?? valid[0].cik, name: valid[0].name, value: valid[0][key] };
  };

  const leaders = {
    highestRevenue: leaderFor('revenue'),
    highestNetIncome: leaderFor('netIncome'),
    largestAssets: leaderFor('assets'),
    highestNetMarginPct: leaderFor('netProfitMarginPct'),
  };

  const names = profiles.map((p) => p.ticker || p.name).join(' vs ');
  const summary = `Compared ${profiles.length} companies on latest SEC EDGAR ${formFilter} XBRL financials (${names}).${
    leaders.highestRevenue ? ` Revenue leader: ${leaders.highestRevenue.name} (${formatUsd(leaders.highestRevenue.value as number)}).` : ''
  }`;

  return {
    summary,
    form: formFilter,
    companies: profiles,
    leaders,
    source: XBRL_CONCEPT_BASE,
  };
}
