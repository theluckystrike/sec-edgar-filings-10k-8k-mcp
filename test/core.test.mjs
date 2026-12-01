import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  padCik,
  parseForm4Xml,
  secCompanyFilings,
  secCompanySearch,
  secFilingCompare,
  secInsiderTrades,
  secXbrlFinancials,
} from '../dist/core.js';

const MOCK_TICKERS = JSON.stringify({
  '0': { cik_str: 320193, ticker: 'AAPL', title: 'Apple Inc.' },
  '1': { cik_str: 789019, ticker: 'MSFT', title: 'MICROSOFT CORP' },
  '2': { cik_str: 1045810, ticker: 'NVDA', title: 'NVIDIA CORP' },
});

const MOCK_SUBMISSIONS = JSON.stringify({
  cik: '0000320193',
  name: 'Apple Inc.',
  tickers: ['AAPL'],
  exchanges: ['Nasdaq'],
  sic: '3571',
  sicDescription: 'Electronic Computers',
  category: 'Large accelerated filer',
  fiscalYearEnd: '0928',
  stateOfIncorporation: 'CA',
  ein: '942404110',
  addresses: {
    business: { street1: 'ONE APPLE PARK WAY', city: 'CUPERTINO', stateOrCountry: 'CA', zipCode: '95014' },
  },
  filings: {
    recent: {
      accessionNumber: [
        '0000320193-26-000101',
        '0000320193-26-000099',
        '0000320193-26-000088',
      ],
      filingDate: ['2026-11-01', '2026-10-29', '2026-10-15'],
      reportDate: ['2026-09-26', '2026-10-29', '2026-10-13'],
      form: ['10-K', '8-K', '4'],
      size: [15400000, 420000, 12000],
      isXBRL: [1, 1, 0],
      isInlineXBRL: [1, 1, 0],
      primaryDocument: ['aapl-20260926.htm', 'aapl-20261029.htm', 'xslF345X05/wk-form4_12345.xml'],
      primaryDocDescription: ['10-K', '8-K', 'FORM 4'],
      items: [[], ['2.02', '9.01'], []],
    },
  },
});

const MOCK_FORM4_XML = `<?xml version="1.0"?>
<ownershipDocument>
  <reportingOwner>
    <reportingOwnerId><rptOwnerName>COOK TIMOTHY D</rptOwnerName></reportingOwnerId>
    <reportingOwnerRelationship>
      <isDirector>1</isDirector>
      <isOfficer>1</isOfficer>
      <officerTitle>Chief Executive Officer</officerTitle>
    </reportingOwnerRelationship>
  </reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>
      <securityTitle><value>Common Stock</value></securityTitle>
      <transactionDate><value>2026-10-13</value></transactionDate>
      <transactionCoding><transactionCode>S</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>50000</value></transactionShares>
        <transactionPricePerShare><value>225.50</value></transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>D</value></transactionAcquiredDisposedCode>
      </transactionAmounts>
      <postTransactionAmounts>
        <sharesOwnedFollowingTransaction><value>3200000</value></sharesOwnedFollowingTransaction>
      </postTransactionAmounts>
    </nonDerivativeTransaction>
  </nonDerivativeTable>
</ownershipDocument>`;

const makeConcept = (entityName, tag, val) =>
  JSON.stringify({
    cik: 320193,
    taxonomy: 'us-gaap',
    tag,
    label: tag,
    entityName,
    units: {
      USD: [
        {
          start: '2025-09-28',
          end: '2026-09-26',
          val,
          accn: '0000320193-26-000101',
          fy: 2026,
          fp: 'FY',
          form: '10-K',
          filed: '2026-11-01',
        },
      ],
    },
  });

const mockFetch = async (url) => {
  if (url.includes('company_tickers.json')) return MOCK_TICKERS;
  if (url.includes('/submissions/CIK0000320193.json')) return MOCK_SUBMISSIONS;
  if (url.includes('wk-form4_12345.xml')) return MOCK_FORM4_XML;
  if (url.includes('CIK0000320193') && url.includes('RevenueFromContractWithCustomerExcludingAssessedTax')) {
    return makeConcept('Apple Inc.', 'RevenueFromContractWithCustomerExcludingAssessedTax', 415000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('NetIncomeLoss')) {
    return makeConcept('Apple Inc.', 'NetIncomeLoss', 105000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('OperatingIncomeLoss')) {
    return makeConcept('Apple Inc.', 'OperatingIncomeLoss', 128000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('Assets')) {
    return makeConcept('Apple Inc.', 'Assets', 365000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('Liabilities')) {
    return makeConcept('Apple Inc.', 'Liabilities', 290000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('CashAndCashEquivalentsAtCarryingValue')) {
    return makeConcept('Apple Inc.', 'CashAndCashEquivalentsAtCarryingValue', 32000000000);
  }
  if (url.includes('CIK0000320193') && url.includes('EarningsPerShareDiluted')) {
    return JSON.stringify({
      cik: 320193,
      taxonomy: 'us-gaap',
      tag: 'EarningsPerShareDiluted',
      label: 'Diluted EPS',
      entityName: 'Apple Inc.',
      units: {
        'USD/shares': [
          { start: '2025-09-28', end: '2026-09-26', val: 6.95, accn: '0000320193-26-000101', fy: 2026, fp: 'FY', form: '10-K', filed: '2026-11-01' },
        ],
      },
    });
  }
  if (url.includes('CIK0000789019') && url.includes('RevenueFromContractWithCustomerExcludingAssessedTax')) {
    return makeConcept('MICROSOFT CORP', 'RevenueFromContractWithCustomerExcludingAssessedTax', 280000000000);
  }
  if (url.includes('CIK0000789019') && url.includes('NetIncomeLoss')) {
    return makeConcept('MICROSOFT CORP', 'NetIncomeLoss', 95000000000);
  }
  if (url.includes('CIK0000789019') && url.includes('Assets')) {
    return makeConcept('MICROSOFT CORP', 'Assets', 512000000000);
  }
  throw new Error('HTTP 404');
};

test('padCik normalizes numeric and prefixed CIK strings', () => {
  assert.equal(padCik('320193'), '0000320193');
  assert.equal(padCik('CIK0000320193'), '0000320193');
  assert.throws(() => padCik('abc'), /Invalid CIK/);
});

test('secCompanySearch resolves ticker and enriches profile', async () => {
  const res = await secCompanySearch(mockFetch, { query: 'AAPL' });
  assert.equal(res.matches[0].cik, '0000320193');
  assert.equal(res.topProfile.industry, 'Electronic Computers');
});

test('secCompanyFilings filters forms and decodes 8-K items', async () => {
  const res = await secCompanyFilings(mockFetch, { cik: '0000320193', forms: ['10-K', '8-K'] });
  assert.equal(res.count, 2);
  assert.equal(res.filings[0].form, '10-K');
  assert.equal(res.filings[1].form, '8-K');
  assert.equal(res.filings[1].items[0].code, '2.02');
  assert.match(res.filings[1].items[0].description, /Results of Operations/);
});

test('parseForm4Xml and secInsiderTrades extract insider transactions', async () => {
  const parsed = parseForm4Xml(MOCK_FORM4_XML);
  assert.equal(parsed.reportingOwner, 'COOK TIMOTHY D');
  assert.equal(parsed.transactions[0].code, 'S');
  assert.equal(parsed.transactions[0].shares, 50000);

  const res = await secInsiderTrades(mockFetch, { ticker: 'AAPL', limit: 5, parse_xml_count: 1 });
  assert.equal(res.count, 1);
  assert.equal(res.filings[0].parsed.reportingOwner, 'COOK TIMOTHY D');
  assert.equal(res.filings[0].parsed.transactions[0].totalValueUsd, 11275000);
});

test('secXbrlFinancials returns summary snapshot and derived margins', async () => {
  const res = await secXbrlFinancials(mockFetch, { ticker: 'AAPL', metric: 'summary', form: '10-K' });
  assert.equal(res.latestSnapshot.revenue.value, 415000000000);
  assert.equal(res.latestSnapshot.net_income.value, 105000000000);
  assert.equal(res.derivedRatios.netProfitMarginPct, 25.3);
});

test('secFilingCompare compares two companies and identifies leaders', async () => {
  const res = await secFilingCompare(mockFetch, { companies: [{ ticker: 'AAPL' }, { ticker: 'MSFT' }] });
  assert.equal(res.companies.length, 2);
  assert.equal(res.leaders.highestRevenue.ticker, 'AAPL');
  assert.equal(res.leaders.largestAssets.ticker, 'MSFT');
});
