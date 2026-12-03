// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  compareBlsSeries,
  getCpiInflation,
  getNonfarmPayrolls,
  getSeriesData,
  getUnemploymentRate,
  InputError,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'us-bls-public-labor-cpi',
  metaDescription:
    'Live US Bureau of Labor Statistics (BLS) public time series for CPI inflation, unemployment rates, nonfarm payrolls, and wages over MCP.',
  intro:
    'Live US Bureau of Labor Statistics (BLS) public macro and labor data covering CPI-U inflation, unemployment rates, nonfarm payrolls, and custom series comparisons.',
};

export const TOOL_INFO = [
  {
    name: 'get_series_data',
    blurb: 'Query any US BLS public time series by series ID (such as CUSR0000SA0, LNS14000000, or CES0000000001).',
  },
  {
    name: 'get_cpi_inflation',
    blurb: 'Fetch US Consumer Price Index (CPI-U) for all items, core, food, energy, or shelter with computed MoM and YoY inflation.',
  },
  {
    name: 'get_unemployment_rate',
    blurb: 'Fetch US unemployment rate (U-3 or U-6) or labor force participation rate with monthly and 12-month changes.',
  },
  {
    name: 'get_nonfarm_payrolls',
    blurb: 'Fetch US nonfarm payrolls (total, private, manufacturing) or average hourly earnings with net monthly job change.',
  },
  {
    name: 'compare_bls_series',
    blurb: 'Compare 2 to 4 BLS time series side by side with latest values, prior period deltas, and YoY growth.',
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
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream US BLS API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_series_data',
    {
      title: 'Get US BLS time series data',
      description:
        'Fetch recent observations from the US Bureau of Labor Statistics Public API v1 for any valid BLS series ID.',
      inputSchema: {
        series_id: z.string().min(6).describe('BLS series ID (e.g. "CUSR0000SA0", "LNS14000000", "CES0000000001").'),
        limit: z.number().int().min(1).max(60).optional().describe('Max observations to return (default 12, max 60).'),
        year: z.number().int().min(1990).max(2035).optional().describe('Optional calendar year filter.'),
      },
      annotations: { title: 'Get US BLS time series data', ...RO },
    },
    wrap((a: any) => getSeriesData(fetchText, a))
  );

  server.registerTool(
    'get_cpi_inflation',
    {
      title: 'Get US CPI inflation data',
      description:
        'Fetch US Consumer Price Index (CPI-U) observations and computed month-over-month and year-over-year inflation percentages.',
      inputSchema: {
        category: z
          .enum(['all_items', 'core', 'food', 'energy', 'shelter'])
          .optional()
          .describe('CPI category: all_items (default), core, food, energy, or shelter.'),
        months: z.number().int().min(1).max(36).optional().describe('Number of recent monthly observations (default 12).'),
      },
      annotations: { title: 'Get US CPI inflation data', ...RO },
    },
    wrap((a: any) => getCpiInflation(fetchText, a))
  );

  server.registerTool(
    'get_unemployment_rate',
    {
      title: 'Get US unemployment rate',
      description:
        'Fetch US civilian unemployment rate (U-3), U-6 underutilization rate, or labor force participation rate from BLS.',
      inputSchema: {
        measure: z
          .enum(['u3', 'u6', 'participation'])
          .optional()
          .describe('Measure: u3 (default), u6, or participation.'),
        months: z.number().int().min(1).max(36).optional().describe('Number of recent monthly observations (default 12).'),
      },
      annotations: { title: 'Get US unemployment rate', ...RO },
    },
    wrap((a: any) => getUnemploymentRate(fetchText, a))
  );

  server.registerTool(
    'get_nonfarm_payrolls',
    {
      title: 'Get US nonfarm payrolls',
      description:
        'Fetch US nonfarm payroll employment (total, private, manufacturing) or average hourly earnings with monthly and YoY changes.',
      inputSchema: {
        sector: z
          .enum(['total', 'private', 'manufacturing', 'hourly_earnings'])
          .optional()
          .describe('Sector: total (default), private, manufacturing, or hourly_earnings.'),
        months: z.number().int().min(1).max(36).optional().describe('Number of recent monthly observations (default 12).'),
      },
      annotations: { title: 'Get US nonfarm payrolls', ...RO },
    },
    wrap((a: any) => getNonfarmPayrolls(fetchText, a))
  );

  server.registerTool(
    'compare_bls_series',
    {
      title: 'Compare US BLS time series',
      description:
        'Fetch 2 to 4 US BLS series IDs in parallel and return a side-by-side comparison of latest values, MoM changes, and YoY growth.',
      inputSchema: {
        series_ids: z
          .array(z.string().min(6))
          .min(2)
          .max(4)
          .describe('Array of 2 to 4 BLS series IDs (e.g. ["CUSR0000SA0", "LNS14000000"]).'),
      },
      annotations: { title: 'Compare US BLS time series', ...RO },
    },
    wrap((a: any) => compareBlsSeries(fetchText, a))
  );

  return server;
}
