// Pure domain logic for US Bureau of Labor Statistics Public API v1 (api.bls.gov/publicAPI/v1/timeseries/data/).
import type { FetchText } from './types.js';

export const REPO = 'us-bls-public-labor-cpi-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const BLS_BASE = 'https://api.bls.gov/publicAPI/v1/timeseries/data';
export const FRED_CSV_BASE = 'https://fred.stlouisfed.org/graph/fredgraph.csv';

const BLS_TO_FRED: Record<string, string> = {
  CUSR0000SA0: 'CPIAUCSL',
  CUUR0000SA0: 'CPIAUCNS',
  CUSR0000SA0L1E: 'CPILFESL',
  CUSR0000SAF1: 'CPIUFDSL',
  CUSR0000SA0E: 'CPIENGSL',
  CUSR0000SAH1: 'CUSR0000SAH1',
  LNS14000000: 'UNRATE',
  LNS13327709: 'U6RATE',
  LNS11300000: 'CIVPART',
  CES0000000001: 'PAYEMS',
  CES0500000001: 'USPRIV',
  CES3000000001: 'MANEMP',
  CES0500000003: 'CES0500000003',
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const CPI_SERIES: Record<'all_items' | 'core' | 'food' | 'energy' | 'shelter', { id: string; label: string }> = {
  all_items: { id: 'CUSR0000SA0', label: 'CPI-U All Items (Seasonally Adjusted)' },
  core: { id: 'CUSR0000SA0L1E', label: 'Core CPI-U All Items Less Food and Energy (SA)' },
  food: { id: 'CUSR0000SAF1', label: 'CPI-U Food (SA)' },
  energy: { id: 'CUSR0000SA0E', label: 'CPI-U Energy (SA)' },
  shelter: { id: 'CUSR0000SAH1', label: 'CPI-U Shelter (SA)' },
};

export const UNEMPLOYMENT_SERIES: Record<'u3' | 'u6' | 'participation', { id: string; label: string; unit: string }> = {
  u3: { id: 'LNS14000000', label: 'US Civilian Unemployment Rate (U-3, SA)', unit: '%' },
  u6: { id: 'LNS13327709', label: 'US Total Unemployed Plus Marginally Attached and Part-Time (U-6, SA)', unit: '%' },
  participation: { id: 'LNS11300000', label: 'US Civilian Labor Force Participation Rate (SA)', unit: '%' },
};

export const PAYROLL_SERIES: Record<'total' | 'private' | 'manufacturing' | 'hourly_earnings', { id: string; label: string; unit: string }> = {
  total: { id: 'CES0000000001', label: 'US Total Nonfarm Payroll Employment (SA)', unit: 'thousands' },
  private: { id: 'CES0500000001', label: 'US Total Private Payroll Employment (SA)', unit: 'thousands' },
  manufacturing: { id: 'CES3000000001', label: 'US Manufacturing Payroll Employment (SA)', unit: 'thousands' },
  hourly_earnings: { id: 'CES0500000003', label: 'US Average Hourly Earnings of All Private Employees (SA)', unit: 'USD/hour' },
};

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface RawBlsDatum {
  year: string;
  period: string;
  periodName: string;
  latest?: string;
  value: string;
  footnotes?: Array<{ code?: string; text?: string }>;
}

interface RawBlsResponse {
  status?: string;
  message?: string[];
  Results?: {
    series?: Array<{
      seriesID: string;
      data: RawBlsDatum[];
    }>;
  };
}

export interface BlsObservation {
  year: number;
  period: string;
  period_name: string;
  date_label: string;
  value: number;
  latest: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function validateSeriesId(raw: string): string {
  const id = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,25}$/.test(id)) {
    throw new InputError(`Invalid BLS series_id "${raw}". Example: CUSR0000SA0, LNS14000000, or CES0000000001.`);
  }
  return id;
}

export function parseFredCsvToBls(csv: string): BlsObservation[] {
  const lines = csv.trim().split(/\r?\n/);
  const out: BlsObservation[] = [];
  for (let i = 1; i < lines.length; i++) {
    const [dateStr, valStr] = lines[i].split(',');
    if (!dateStr || !valStr || valStr === '.') continue;
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(dateStr.trim());
    const val = Number(valStr.trim());
    if (!m || !Number.isFinite(val)) continue;
    const year = Number(m[1]);
    const monthNum = Number(m[2]);
    const periodName = MONTH_NAMES[monthNum - 1] ?? `M${m[2]}`;
    out.push({
      year,
      period: `M${m[2]}`,
      period_name: periodName,
      date_label: `${periodName} ${year}`,
      value: val,
      latest: false,
    });
  }
  out.reverse();
  if (out.length > 0) out[0].latest = true;
  return out.slice(0, 60);
}

async function fetchBlsSeries(fetchText: FetchText, seriesId: string): Promise<{ observations: BlsObservation[]; source_url: string; messages: string[] }> {
  const url = `${BLS_BASE}/${encodeURIComponent(seriesId)}`;
  try {
    const raw = JSON.parse(await fetchText(url, { cacheTtl: 3600 })) as RawBlsResponse;
    if (raw.status === 'REQUEST_SUCCEEDED') {
      const series = raw.Results?.series?.[0];
      const data = series?.data ?? [];
      const observations: BlsObservation[] = data
        .filter((d) => d.period !== 'M13' && Number.isFinite(Number(d.value)))
        .map((d) => ({
          year: Number(d.year),
          period: d.period,
          period_name: d.periodName,
          date_label: `${d.periodName} ${d.year}`,
          value: Number(d.value),
          latest: d.latest === 'true',
        }));
      return { observations, source_url: url, messages: raw.message ?? [] };
    }
    const detail = Array.isArray(raw.message) && raw.message.length ? raw.message.join('; ') : raw.status ?? 'unknown error';
    if (!/daily threshold|REQUEST_NOT_PROCESSED/i.test(`${raw.status ?? ''} ${detail}`)) {
      throw new Error(`BLS API rejected ${seriesId}: ${detail}`);
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('BLS API rejected')) throw e;
  }

  // Fallback to FRED public BLS mirror CSV when BLS v1 shared-IP daily quota is reached.
  const fredId = BLS_TO_FRED[seriesId] ?? seriesId;
  const fredUrl = `${FRED_CSV_BASE}?id=${encodeURIComponent(fredId)}`;
  const csv = await fetchText(fredUrl, { cacheTtl: 3600, accept: 'text/csv,text/plain,*/*' });
  const observations = parseFredCsvToBls(csv);
  if (observations.length === 0) {
    throw new Error(`No BLS observations available for ${seriesId} via BLS v1 or FRED mirror (${fredId}).`);
  }
  return {
    observations,
    source_url: fredUrl,
    messages: [`Served via FRED official BLS mirror (${fredId}) due to BLS v1 shared-IP daily threshold.`],
  };
}

function findSamePeriodPriorYear(obs: BlsObservation[], ref: BlsObservation): BlsObservation | null {
  return obs.find((o) => o.year === ref.year - 1 && o.period === ref.period) ?? null;
}

export async function getSeriesData(fetchText: FetchText, args: { series_id: string; limit?: number; year?: number }) {
  const seriesId = validateSeriesId(args.series_id);
  const limit = Math.min(Math.max(1, args.limit ?? 12), 60);
  const { observations, source_url, messages } = await fetchBlsSeries(fetchText, seriesId);
  const filtered = args.year ? observations.filter((o) => o.year === args.year) : observations;
  const sliced = filtered.slice(0, limit);
  const latest = sliced[0] ?? null;
  return {
    summary: latest
      ? `BLS ${seriesId}: latest ${latest.value} (${latest.date_label}), returning ${sliced.length} observation(s).`
      : `BLS ${seriesId}: no observations returned${args.year ? ` for year ${args.year}` : ''}.`,
    series_id: seriesId,
    latest,
    observations: sliced,
    messages,
    source_url,
  };
}

export async function getCpiInflation(
  fetchText: FetchText,
  args: { category?: 'all_items' | 'core' | 'food' | 'energy' | 'shelter'; months?: number }
) {
  const category = args.category ?? 'all_items';
  const meta = CPI_SERIES[category];
  const months = Math.min(Math.max(1, args.months ?? 12), 36);
  const { observations, source_url } = await fetchBlsSeries(fetchText, meta.id);
  const latest = observations[0] ?? null;
  const prev = observations[1] ?? null;
  const priorYear = latest ? findSamePeriodPriorYear(observations, latest) : null;
  const momPct = latest && prev && prev.value !== 0 ? round2(((latest.value - prev.value) / prev.value) * 100) : null;
  const yoyPct = latest && priorYear && priorYear.value !== 0 ? round2(((latest.value - priorYear.value) / priorYear.value) * 100) : null;
  return {
    summary: latest
      ? `${meta.label} (${latest.date_label}): index ${latest.value}${yoyPct !== null ? `, YoY ${yoyPct}%` : ''}${momPct !== null ? `, MoM ${momPct}%` : ''}.`
      : `No CPI observations returned for ${meta.id}.`,
    category,
    series_id: meta.id,
    label: meta.label,
    latest,
    mom_pct: momPct,
    yoy_pct: yoyPct,
    observations: observations.slice(0, months),
    source_url,
  };
}

export async function getUnemploymentRate(
  fetchText: FetchText,
  args: { measure?: 'u3' | 'u6' | 'participation'; months?: number }
) {
  const measure = args.measure ?? 'u3';
  const meta = UNEMPLOYMENT_SERIES[measure];
  const months = Math.min(Math.max(1, args.months ?? 12), 36);
  const { observations, source_url } = await fetchBlsSeries(fetchText, meta.id);
  const latest = observations[0] ?? null;
  const prev = observations[1] ?? null;
  const priorYear = latest ? findSamePeriodPriorYear(observations, latest) : null;
  const momChangePp = latest && prev ? round2(latest.value - prev.value) : null;
  const yoyChangePp = latest && priorYear ? round2(latest.value - priorYear.value) : null;
  return {
    summary: latest
      ? `${meta.label} (${latest.date_label}): ${latest.value}%${momChangePp !== null ? ` (${momChangePp >= 0 ? '+' : ''}${momChangePp} pp MoM` : ''}${yoyChangePp !== null ? `, ${yoyChangePp >= 0 ? '+' : ''}${yoyChangePp} pp YoY)` : ')'}.`
      : `No unemployment observations returned for ${meta.id}.`,
    measure,
    series_id: meta.id,
    label: meta.label,
    unit: meta.unit,
    latest,
    mom_change_pp: momChangePp,
    yoy_change_pp: yoyChangePp,
    observations: observations.slice(0, months),
    source_url,
  };
}

export async function getNonfarmPayrolls(
  fetchText: FetchText,
  args: { sector?: 'total' | 'private' | 'manufacturing' | 'hourly_earnings'; months?: number }
) {
  const sector = args.sector ?? 'total';
  const meta = PAYROLL_SERIES[sector];
  const months = Math.min(Math.max(1, args.months ?? 12), 36);
  const { observations, source_url } = await fetchBlsSeries(fetchText, meta.id);
  const latest = observations[0] ?? null;
  const prev = observations[1] ?? null;
  const priorYear = latest ? findSamePeriodPriorYear(observations, latest) : null;
  const momChange = latest && prev ? round2(latest.value - prev.value) : null;
  const yoyChange = latest && priorYear ? round2(latest.value - priorYear.value) : null;
  const yoyPct = latest && priorYear && priorYear.value !== 0 ? round2(((latest.value - priorYear.value) / priorYear.value) * 100) : null;
  return {
    summary: latest
      ? `${meta.label} (${latest.date_label}): ${latest.value} ${meta.unit}${momChange !== null ? ` (${momChange >= 0 ? '+' : ''}${momChange} MoM` : ''}${yoyPct !== null ? `, ${yoyPct >= 0 ? '+' : ''}${yoyPct}% YoY)` : ')'}.`
      : `No payroll observations returned for ${meta.id}.`,
    sector,
    series_id: meta.id,
    label: meta.label,
    unit: meta.unit,
    latest,
    mom_change: momChange,
    yoy_change: yoyChange,
    yoy_pct: yoyPct,
    observations: observations.slice(0, months),
    source_url,
  };
}

export async function compareBlsSeries(fetchText: FetchText, args: { series_ids: string[] }) {
  if (!Array.isArray(args.series_ids) || args.series_ids.length < 2 || args.series_ids.length > 4) {
    throw new InputError('Provide between 2 and 4 BLS series IDs to compare.');
  }
  const ids = args.series_ids.map(validateSeriesId);
  const results = await Promise.all(
    ids.map(async (id) => {
      const { observations, source_url } = await fetchBlsSeries(fetchText, id);
      const latest = observations[0] ?? null;
      const prev = observations[1] ?? null;
      const priorYear = latest ? findSamePeriodPriorYear(observations, latest) : null;
      return {
        series_id: id,
        latest_date: latest?.date_label ?? null,
        latest_value: latest?.value ?? null,
        mom_change: latest && prev ? round2(latest.value - prev.value) : null,
        yoy_pct: latest && priorYear && priorYear.value !== 0 ? round2(((latest.value - priorYear.value) / priorYear.value) * 100) : null,
        source_url,
      };
    })
  );
  return {
    summary: `Compared ${results.length} US BLS series: ${results.map((r) => `${r.series_id}=${r.latest_value ?? 'n/a'} (${r.latest_date ?? 'n/a'})`).join(', ')}.`,
    series: results,
    source_url: `${BLS_BASE}/${ids[0]}`,
  };
}
