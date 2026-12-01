// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  BUNDLE_URL,
  FREE_SERVERS_URL,
  InputError,
  REPO,
  secCompanyFilings,
  secCompanySearch,
  secFilingCompare,
  secInsiderTrades,
  secXbrlFinancials,
  SERVICES_URL,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'sec-edgar-filings',
  metaDescription:
    'Live U.S. SEC EDGAR MCP server for 10-K, 10-Q, and 8-K filings, Form 4 insider trades, and XBRL financial facts from data.sec.gov. Free keyless hosted endpoint.',
  intro:
    'Live U.S. SEC EDGAR company filings (10-K, 10-Q, 8-K), Form 4 insider trades, and audited XBRL financial facts for AI assistants, read directly from the official data.sec.gov API.',
};

export const TOOL_INFO = [
  {
    name: 'sec_company_search',
    blurb: 'Search U.S. public companies by ticker, name, or CIK with full SEC profile metadata (SIC, exchange, fiscal year end, address).',
  },
  {
    name: 'sec_company_filings',
    blurb: 'Retrieve recent SEC 10-K, 10-Q, 8-K, DEF 14A, and other filings with decoded 8-K item descriptions and direct EDGAR document links.',
  },
  {
    name: 'sec_insider_trades',
    blurb: 'Fetch recent Form 4 insider trading filings with parsed insider names, titles, transaction codes, share counts, and dollar values.',
  },
  {
    name: 'sec_xbrl_financials',
    blurb: 'Query audited US-GAAP XBRL financial facts (revenue, net income, operating income, assets, liabilities, cash, diluted EPS, or any custom US-GAAP tag).',
  },
  {
    name: 'sec_filing_compare',
    blurb: 'Compare 2 to 5 public companies side by side on latest SEC 10-K or 10-Q XBRL revenue, net income, margins, assets, cash, and EPS.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream SEC EDGAR API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => unknown) => async (a: A) => {
  try {
    return ok((await fn(a)) as any);
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION, websiteUrl: FREE_SERVERS_URL } as any, {
    instructions:
      'Live U.S. SEC EDGAR company filings (10-K, 10-Q, 8-K), Form 4 insider trades, and XBRL financial facts from data.sec.gov (no API key required). ' +
      'Use sec_company_search to resolve a ticker or company name to a 10-digit CIK, sec_company_filings for 10-K/10-Q/8-K filings with decoded 8-K event items, ' +
      'sec_insider_trades for parsed Form 4 insider buys and sells, sec_xbrl_financials for audited US-GAAP financial time series, and sec_filing_compare for multi-company comparisons. ' +
      `Explore more free live-data MCP servers at ${FREE_SERVERS_URL} or unlock commercial MCP tools in the Zovo Pro Bundle at ${BUNDLE_URL}. Custom MCP builds: ${SERVICES_URL}.`,
  });

  server.registerTool(
    'sec_company_search',
    {
      title: 'Search SEC EDGAR companies',
      description:
        'Search U.S. SEC EDGAR registered companies by ticker symbol (e.g. "AAPL", "MSFT"), company name (e.g. "Apple", "Nvidia"), or 10-digit CIK. Returns matching CIKs, tickers, EDGAR URLs, and optional full company profile (SIC, industry, exchange, category, fiscal year end, business address).',
      inputSchema: {
        query: z.string().min(1).describe('Ticker symbol, company name, or CIK number (e.g. "AAPL", "Microsoft", "0000320193").'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum matches to return (1 to 25). Default 10.'),
        include_profile: z
          .boolean()
          .optional()
          .describe('Fetch full SEC submissions profile for the top match (SIC, exchange, fiscal year end, address). Default true.'),
      },
      annotations: { title: 'Search SEC EDGAR companies', ...RO },
    },
    wrap((a: any) => secCompanySearch(fetchText, a))
  );

  server.registerTool(
    'sec_company_filings',
    {
      title: 'Get SEC company filings (10-K, 10-Q, 8-K)',
      description:
        'Retrieve recent official SEC EDGAR filings for a public company by ticker or 10-digit CIK. Filter by form types (e.g. ["10-K", "10-Q", "8-K"]), start_date, and end_date. Returns filing dates, report dates, accession numbers, decoded 8-K item descriptions, and direct SEC EDGAR document URLs.',
      inputSchema: {
        ticker: z.string().optional().describe('Stock ticker symbol (e.g. "AAPL", "NVDA", "JPM"). Provide ticker or cik.'),
        cik: z.string().optional().describe('SEC CIK number (e.g. "0000320193" or "320193"). Provide cik or ticker.'),
        forms: z
          .array(z.string())
          .optional()
          .describe('Optional list of SEC form types to filter by (e.g. ["10-K", "10-Q", "8-K", "DEF 14A"]). Omit for all forms.'),
        start_date: z.string().optional().describe('Optional minimum filing date inclusive (YYYY-MM-DD).'),
        end_date: z.string().optional().describe('Optional maximum filing date inclusive (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum filings to return (1 to 50). Default 15.'),
      },
      annotations: { title: 'Get SEC company filings (10-K, 10-Q, 8-K)', ...RO },
    },
    wrap((a: any) => secCompanyFilings(fetchText, a))
  );

  server.registerTool(
    'sec_insider_trades',
    {
      title: 'Get Form 4 insider trading filings',
      description:
        'Retrieve recent SEC Form 4 insider trading filings for a company by ticker or CIK, and parse the top Form 4 XML documents to extract insider names, officer/director roles, transaction dates, buy/sell/grant codes, share counts, prices, and total transaction values.',
      inputSchema: {
        ticker: z.string().optional().describe('Stock ticker symbol (e.g. "AAPL", "TSLA"). Provide ticker or cik.'),
        cik: z.string().optional().describe('SEC CIK number (e.g. "0000320193"). Provide cik or ticker.'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum Form 4 filings to list (1 to 25). Default 10.'),
        parse_xml_count: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .describe('Number of most recent Form 4 XML filings to parse for full transaction details (0 to 5). Default 3.'),
      },
      annotations: { title: 'Get Form 4 insider trading filings', ...RO },
    },
    wrap((a: any) => secInsiderTrades(fetchText, a))
  );

  server.registerTool(
    'sec_xbrl_financials',
    {
      title: 'Get SEC XBRL financial facts',
      description:
        'Query official audited US-GAAP XBRL financial facts from data.sec.gov for a company by ticker or CIK. Supports preset metrics ("summary", "revenue", "net_income", "operating_income", "assets", "liabilities", "cash", "stockholders_equity", "eps_diluted") or any custom US-GAAP concept tag across annual 10-K or quarterly 10-Q filings.',
      inputSchema: {
        ticker: z.string().optional().describe('Stock ticker symbol (e.g. "AAPL", "MSFT"). Provide ticker or cik.'),
        cik: z.string().optional().describe('SEC CIK number (e.g. "0000320193"). Provide cik or ticker.'),
        metric: z
          .enum([
            'summary',
            'revenue',
            'net_income',
            'operating_income',
            'assets',
            'liabilities',
            'cash',
            'stockholders_equity',
            'eps_diluted',
          ])
          .optional()
          .describe('Preset financial metric or "summary" for a full income statement and balance sheet snapshot. Default "summary".'),
        concept: z
          .string()
          .optional()
          .describe('Optional custom US-GAAP XBRL tag (e.g. "LongTermDebt", "ResearchAndDevelopmentExpense"). Overrides metric if provided.'),
        form: z.enum(['10-K', '10-Q', 'all']).optional().describe('Filing form filter: "10-K" (annual), "10-Q" (quarterly), or "all". Default "10-K".'),
        periods: z.number().int().min(1).max(20).optional().describe('Number of recent periods to return (1 to 20). Default 5.'),
      },
      annotations: { title: 'Get SEC XBRL financial facts', ...RO },
    },
    wrap((a: any) => secXbrlFinancials(fetchText, a))
  );

  server.registerTool(
    'sec_filing_compare',
    {
      title: 'Compare SEC XBRL financials across companies',
      description:
        'Compare 2 to 5 U.S. public companies side by side on their latest SEC EDGAR 10-K or 10-Q XBRL financials: revenue, net income, operating income, total assets, cash, diluted EPS, net profit margin %, operating margin %, and metric leaders.',
      inputSchema: {
        companies: z
          .array(
            z.object({
              ticker: z.string().optional().describe('Stock ticker symbol (e.g. "AAPL").'),
              cik: z.string().optional().describe('SEC CIK number if ticker is omitted.'),
            })
          )
          .min(2)
          .max(5)
          .describe('2 to 5 companies to compare (each identified by ticker or cik).'),
        form: z.enum(['10-K', '10-Q']).optional().describe('Filing period to compare: "10-K" (annual) or "10-Q" (quarterly). Default "10-K".'),
      },
      annotations: { title: 'Compare SEC XBRL financials across companies', ...RO },
    },
    wrap((a: any) => secFilingCompare(fetchText, a))
  );

  return server;
}
