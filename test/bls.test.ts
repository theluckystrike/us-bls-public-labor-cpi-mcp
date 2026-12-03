import { describe, expect, it } from 'vitest';
import {
  compareBlsSeries,
  getCpiInflation,
  getNonfarmPayrolls,
  getSeriesData,
  getUnemploymentRate,
  InputError,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const CPI_JSON = JSON.stringify({
  status: 'REQUEST_SUCCEEDED',
  message: [],
  Results: {
    series: [
      {
        seriesID: 'CUSR0000SA0',
        data: [
          { year: '2026', period: 'M10', periodName: 'October', latest: 'true', value: '320.0' },
          { year: '2026', period: 'M09', periodName: 'September', value: '319.0' },
          { year: '2025', period: 'M10', periodName: 'October', value: '310.0' },
        ],
      },
    ],
  },
});

const UNEMP_JSON = JSON.stringify({
  status: 'REQUEST_SUCCEEDED',
  message: [],
  Results: {
    series: [
      {
        seriesID: 'LNS14000000',
        data: [
          { year: '2026', period: 'M10', periodName: 'October', latest: 'true', value: '4.1' },
          { year: '2026', period: 'M09', periodName: 'September', value: '4.2' },
          { year: '2025', period: 'M10', periodName: 'October', value: '3.9' },
        ],
      },
    ],
  },
});

const PAYROLL_JSON = JSON.stringify({
  status: 'REQUEST_SUCCEEDED',
  message: [],
  Results: {
    series: [
      {
        seriesID: 'CES0000000001',
        data: [
          { year: '2026', period: 'M10', periodName: 'October', latest: 'true', value: '159200' },
          { year: '2026', period: 'M09', periodName: 'September', value: '159000' },
          { year: '2025', period: 'M10', periodName: 'October', value: '157000' },
        ],
      },
    ],
  },
});

const mockFetch: FetchText = async (url) => {
  if (url.includes('CUSR0000SA0')) return CPI_JSON;
  if (url.includes('LNS14000000')) return UNEMP_JSON;
  if (url.includes('CES0000000001')) return PAYROLL_JSON;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('us-bls-public-labor-cpi-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'get_series_data',
      'get_cpi_inflation',
      'get_unemployment_rate',
      'get_nonfarm_payrolls',
      'compare_bls_series',
    ]);
  });

  it('getSeriesData returns structured observations and respects year filter', async () => {
    const res = await getSeriesData(mockFetch, { series_id: 'lns14000000', year: 2026 });
    expect(res.series_id).toBe('LNS14000000');
    expect(res.observations.length).toBe(2);
    expect(res.latest?.value).toBe(4.1);
  });

  it('getSeriesData rejects malformed series ID', async () => {
    await expect(getSeriesData(mockFetch, { series_id: 'BAD!' })).rejects.toThrow(InputError);
  });

  it('getCpiInflation computes MoM and YoY inflation percentages', async () => {
    const res = await getCpiInflation(mockFetch, { category: 'all_items' });
    expect(res.mom_pct).toBe(0.31);
    expect(res.yoy_pct).toBe(3.23);
    expect(res.latest?.date_label).toBe('October 2026');
  });

  it('getUnemploymentRate computes MoM and YoY percentage-point changes', async () => {
    const res = await getUnemploymentRate(mockFetch, { measure: 'u3' });
    expect(res.latest?.value).toBe(4.1);
    expect(res.mom_change_pp).toBe(-0.1);
    expect(res.yoy_change_pp).toBe(0.2);
  });

  it('getNonfarmPayrolls computes net monthly job change and YoY growth', async () => {
    const res = await getNonfarmPayrolls(mockFetch, { sector: 'total' });
    expect(res.mom_change).toBe(200);
    expect(res.yoy_change).toBe(2200);
    expect(res.yoy_pct).toBe(1.4);
  });

  it('compareBlsSeries compares multiple series in parallel', async () => {
    const res = await compareBlsSeries(mockFetch, { series_ids: ['CUSR0000SA0', 'LNS14000000'] });
    expect(res.series.length).toBe(2);
    expect(res.series[0].latest_value).toBe(320);
    expect(res.series[1].latest_value).toBe(4.1);
  });

  it('compareBlsSeries rejects fewer than 2 series', async () => {
    await expect(compareBlsSeries(mockFetch, { series_ids: ['LNS14000000'] })).rejects.toThrow(InputError);
  });

  it('compareBlsSeries rejects more than 4 series', async () => {
    await expect(
      compareBlsSeries(mockFetch, {
        series_ids: ['CUSR0000SA0', 'LNS14000000', 'CES0000000001', 'CUSR0000SA0', 'LNS14000000'],
      })
    ).rejects.toThrow(InputError);
  });

  it('falls back to FRED mirror CSV when BLS v1 daily threshold is reached', async () => {
    const quotaFetch: FetchText = async (url) => {
      if (url.includes('api.bls.gov')) {
        return JSON.stringify({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold reached'] });
      }
      if (url.includes('fredgraph.csv?id=UNRATE')) {
        return 'observation_date,UNRATE\n2025-10-01,3.9\n2026-09-01,4.2\n2026-10-01,4.1\n';
      }
      throw new Error(`Unexpected URL: ${url}`);
    };
    const res = await getUnemploymentRate(quotaFetch, { measure: 'u3' });
    expect(res.latest?.value).toBe(4.1);
    expect(res.source_url).toContain('fredgraph.csv?id=UNRATE');
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
