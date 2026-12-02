# sec-edgar-filings-10k-8k-mcp

Live U.S. SEC EDGAR company filings (10-K, 10-Q, 8-K), Form 4 insider trades, and audited US-GAAP XBRL financial facts served over Model Context Protocol (MCP). Connects directly to the official `data.sec.gov` public API with zero API keys and zero sign-up.

## Hosted endpoint

Connect any Streamable HTTP MCP client directly to the free hosted Cloudflare Worker endpoint.

```text
https://sec-edgar-filings-10k-8k-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `sec_company_search` | Search public companies by ticker, name, or CIK with full SEC profile metadata |
| `sec_company_filings` | Retrieve recent 10-K, 10-Q, 8-K, DEF 14A, and other filings with decoded 8-K item descriptions |
| `sec_insider_trades` | List recent Form 4 filings and parse raw Form 4 XML for insider names, titles, shares, and dollar values |
| `sec_xbrl_financials` | Query audited US-GAAP XBRL facts (revenue, net income, operating income, assets, liabilities, cash, diluted EPS, or custom tags) |
| `sec_filing_compare` | Compare 2 to 5 public companies side by side on latest annual or quarterly XBRL financials and margins |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "sec-edgar-filings": {
      "url": "https://sec-edgar-filings-10k-8k-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

Build and start the local stdio transport with Node 20 or newer.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

All requests to `data.sec.gov` and `www.sec.gov` send a compliant `User-Agent` header (`McpStamp-SEC-EDGAR/1.0 (support@zovo.one)`). Edge caching on Cloudflare Workers applies strictly to HTTP 2xx responses so upstream errors are never cached. Every tool exposes read-only, non-destructive, open-world annotations and negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server is part of the public MCP directory maintained by MCPStamp and Zovo.

- [Live server page and setup guide](https://www.mcpstamp.com/free-servers/sec-edgar-filings-10k-8k-mcp/) with hosted endpoint details and examples for this repo.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.sec-edgar-filings-10k-8k-mcp) with hosted commercial servers and priority endpoints.
