# Data sources

This MCP server reads live public regulatory data from official U.S. Securities and Exchange Commission (SEC) EDGAR endpoints. No API key is required.

## Upstream endpoints

- Company ticker and CIK directory from `https://www.sec.gov/files/company_tickers.json`
- Company submissions and filing index from `https://data.sec.gov/submissions/CIK{cik10}.json`
- Audited US-GAAP XBRL company concept facts from `https://data.sec.gov/api/xbrl/companyconcept/CIK{cik10}/us-gaap/{tag}.json`
- Raw Form 4 insider transaction XML files from `https://www.sec.gov/Archives/edgar/data/{cikNum}/{accessionNoDash}/{xmlDoc}`

## Fair access policy

All upstream requests include the SEC-compliant identification header `User-Agent: McpStamp-SEC-EDGAR/1.0 (support@zovo.one)`. Only HTTP 2xx upstream responses are cached at the Cloudflare edge.
