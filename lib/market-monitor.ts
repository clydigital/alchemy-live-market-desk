import {SCANNER_US_ETFS} from "./technical-scanner-etf-identities.ts";
import { unstable_cache } from "next/cache";
import {cacheMarketPayload} from "./market-payload-cache";
import {expectedHomeEtfSession,fetchHomeEtfHistory,fetchUsRepairHistory,fetchUsEquityCanaryHistory,repairFailureCode,US_REPAIR_SYMBOLS,DIVERGENCE_REPAIR_ETFS,US_EQUITY_CANARY,PREFERRED_US_ETFS,PREFERRED_US_EQUITIES,preferUsEquitySecondaryPrimary,planUsRecovery,homeHistoryNeedsRecovery,canReplaceHomeHistory,XL_FALLBACK_ETFS,type HomeEtf} from "./bluebelly-home-etf-history";
import {ADDITIONAL_US_STOCKS,EUROPE_STOCKS,ASIA_STOCKS,findStockIdentity,activeListingHistoryStart} from "./bluebelly-equity-universe";
import {nasdaqCompletedSessionRange,admitNasdaqSessionDay} from "./bluebelly-nasdaq-session-range.ts";
import {fetchEuropeanStockHistory} from "./bluebelly-europe-stock-history";
import {scanEquityEma,type EquityEmaScan} from "./bluebelly-equity-ema";
import { evaluateMarketSignals, type MarketSignalSnapshot } from "./bluebelly-signal-scan";

import { getMarketData, type BreadthSnapshot, type MarketSeries, type PricePoint } from "@/lib/market";
import { fetchBarchartMoveSnapshot } from "@/lib/providers/barchart-move";
import { readFredSeries } from "@/lib/providers/fred-api-v1";
import {readTreasuryLedger} from "./treasury-ledger-reader";
import {preferLedgerSeries} from "./treasury-ledger-reader-core";
import { fetchTreasuryNominalCurve, NOMINAL_TREASURY_TENORS, type NominalTreasuryMonitorId } from "@/lib/providers/treasury-nominal-curve";

export type MarketMonitorType =
  | "Major Index"
  | "Sector"
  | "AI / Semis"
  | "MAG7"
  | "Metal"
  | "Energy"
  | "FX"
  | "Rates"
  | "Bond ETF"
  | "Credit / Risk"
  | "IPO / New Issue"
  | "US Stock"
  | "Europe Stock"
  | "Asia Stock"
  | "Crypto";

export type MarketMonitorPoint = PricePoint & {
  open?: number | null;
  high?: number | null;
  low?: number | null;
};

export type MarketMonitorRow = {
  id: string;
  symbol: string;
  label: string;
  type: MarketMonitorType;
  benchmark: string | null;
  last: number | null;
  previousClose: number | null;
  sessionOpen: number | null;
  dayChange: number | null;
  gapChange: number | null;
  change3d: number | null;
  change5d: number | null;
  rsi: number | null;
  stochRsi: number | null;
  /** Bounded, source-dated public screening summary, not raw provider candles. */
  screening?: MarketSignalSnapshot | null;
  emaScan?: EquityEmaScan | null;
  volPercentile: number | null;
  relative5d: number | null;
  attentionScore: number;
  hot: boolean;
  contradiction: boolean;
  tags: string[];
  asOf: string | null;
  frequency: "daily" | "monthly";
  sourceName: string;
  sourceUrl: string;
  /** Explicit source venue currency; null for synthetic macro instruments. */
  currency?: string | null;
  /** Source-provided XML entry update time; only used for same-day live admission. */
  sourceUpdatedAt?: string | null;
  points: Array<{ time: number; close: number }>;
};

export type MarketContradiction = {
  id: string;
  title: string;
  detail: string;
  assets: string[];
  priority: number;
  researchQuestion: string;
};

export type MarketResearchTrigger = {
  id: string;
  priority: number;
  assets: string[];
  reason: string;
  researchQuestion: string;
};

export type MarketMonitor = {
  updatedAt: string;
  rows: MarketMonitorRow[];
  /** Official volatility histories for divergence research; not screener instruments. */
  divergenceRows?: MarketMonitorRow[];
  /** Failed secondary refresh attempts; an older valid observation may survive. */
  sectorProviderFailures?: string[];
  breadth: BreadthSnapshot[];
  contradictions: MarketContradiction[];
  researchTriggers: MarketResearchTrigger[];
  limitations: string[];
};

type NasdaqAssetClass = "stocks" | "etf" | "index";
type ExtraSpec = {
  id: string;
  providerSymbol: string;
  assetClass: NasdaqAssetClass;
  label: string;
  type: MarketMonitorType;
  benchmark?: string;
};

type BaseSpec = {
  id: string;
  sourceSymbol: string;
  label: string;
  type: MarketMonitorType;
  benchmark?: string;
};

type RawSeries = {
  id: string;
  symbol: string;
  label: string;
  type: MarketMonitorType;
  benchmark: string | null;
  points: MarketMonitorPoint[];
  sourceName: string;
  sourceUrl: string;
  currency?: string|null;
  frequency: "daily" | "monthly";
  sourceUpdatedAt?: string | null;
};

type FredSpec = {
  id: string;
  seriesId: string;
  label: string;
  type?: MarketMonitorType;
  sourceName?: string;
};

const HISTORY_DAYS = 470;
const EXTRA_REVALIDATE = 60 * 60;

const FRED_RATE_SPECS: FredSpec[] = [
  { id: "us3m-bill", seriesId: "DGS3MO", label: "US 3M Treasury Bill Yield" },
  { id: "us6m-bill", seriesId: "DGS6MO", label: "US 6M Treasury Bill Yield" },
  { id: "us2y", seriesId: "DGS2", label: "US 2Y Yield" },
  { id: "us5y-fred", seriesId: "DGS5", label: "US 5Y Yield · FRED" },
  { id: "us10y-fred", seriesId: "DGS10", label: "US 10Y Yield · FRED" },
  { id: "us20y-fred", seriesId: "DGS20", label: "US 20Y Yield · FRED" },
  { id: "us30y-fred", seriesId: "DGS30", label: "US 30Y Yield · FRED" },
  { id: "us5y-real", seriesId: "DFII5", label: "US 5Y Real Yield" },
  { id: "us5y-breakeven", seriesId: "T5YIE", label: "US 5Y Breakeven Inflation" },
  { id: "us10y-real", seriesId: "DFII10", label: "US 10Y Real Yield" },
  { id: "us10y-breakeven", seriesId: "T10YIE", label: "US 10Y Breakeven Inflation" },
  { id: "fed-funds-effective", seriesId: "DFF", label: "Effective Federal Funds Rate" },
];

const FRED_CREDIT_SPECS: FredSpec[] = [
  { id: "hy-oas", seriesId: "BAMLH0A0HYM2", label: "US High Yield OAS", type: "Credit / Risk" },
  { id: "ccc-oas", seriesId: "BAMLH0A3HYC", label: "US CCC and Lower OAS", type: "Credit / Risk" },
  { id: "ig-oas", seriesId: "BAMLC0A0CM", label: "US Investment Grade OAS", type: "Credit / Risk" },
];

const FRED_CASH_SPECS: FredSpec[] = [
  {
    id: "spx",
    seriesId: "SP500",
    label: "S&P 500 Cash",
    type: "Major Index",
    sourceName: "S&P Dow Jones Indices via FRED",
  },
];

const BASE_SPECS: BaseSpec[] = [
  { id: "spx-proxy", sourceSymbol: "^GSPC", label: "S&P 500 · SPY proxy", type: "Major Index" },
  { id: "rsp", sourceSymbol: "RSP", label: "S&P 500 Equal Weight", type: "Major Index", benchmark: "spx" },
  { id: "nasdaq-comp", sourceSymbol: "^IXIC", label: "Nasdaq Composite", type: "Major Index", benchmark: "spx" },
  { id: "soxx", sourceSymbol: "SOXX", label: "SOXX Semiconductors", type: "AI / Semis", benchmark: "ndx" },
  { id: "amd", sourceSymbol: "AMD", label: "AMD", type: "AI / Semis", benchmark: "ndx" },
  { id: "aapl", sourceSymbol: "AAPL", label: "Apple", type: "MAG7", benchmark: "ndx" },
  { id: "msft", sourceSymbol: "MSFT", label: "Microsoft", type: "MAG7", benchmark: "ndx" },
  { id: "amzn", sourceSymbol: "AMZN", label: "Amazon", type: "MAG7", benchmark: "ndx" },
  { id: "googl", sourceSymbol: "GOOGL", label: "Alphabet", type: "MAG7", benchmark: "ndx" },
  { id: "meta", sourceSymbol: "META", label: "Meta", type: "MAG7", benchmark: "ndx" },
  { id: "nvda", sourceSymbol: "NVDA", label: "Nvidia", type: "MAG7", benchmark: "ndx" },
  { id: "tsla", sourceSymbol: "TSLA", label: "Tesla", type: "MAG7", benchmark: "ndx" },
  { id: "gold-proxy", sourceSymbol: "GLD", label: "Gold · GLD proxy", type: "Metal" },
  { id: "silver", sourceSymbol: "SLV", label: "Silver · SLV proxy", type: "Metal", benchmark: "gold" },
  { id: "copper", sourceSymbol: "CPER", label: "Copper · CPER proxy", type: "Metal" },
  { id: "gdx", sourceSymbol: "GDX", label: "Gold Miners · GDX", type: "Metal", benchmark: "gold" },
  { id: "dxy", sourceSymbol: "UUP", label: "US Dollar · UUP proxy", type: "FX" },
  { id: "eur", sourceSymbol: "FXE", label: "Euro · FXE proxy", type: "FX" },
  { id: "gbp", sourceSymbol: "FXB", label: "Sterling · FXB proxy", type: "FX" },
  { id: "cad", sourceSymbol: "FXC", label: "Canadian Dollar · FXC proxy", type: "FX" },
  { id: "usdjpy", sourceSymbol: "JPY=X", label: "USDJPY · ECB cross", type: "FX" },
  { id: "wti", sourceSymbol: "CL=F", label: "WTI Spot", type: "Energy" },
  { id: "brent", sourceSymbol: "BZ=F", label: "Brent Spot", type: "Energy" },
  { id: "gasoline", sourceSymbol: "RB=F", label: "NYH Gasoline Spot", type: "Energy", benchmark: "wti" },
  { id: "distillate", sourceSymbol: "HO=F", label: "NYH Heating Oil Spot", type: "Energy", benchmark: "wti" },
  { id: "us5y", sourceSymbol: "^FVX", label: "US 5Y Yield", type: "Rates" },
  { id: "us10y", sourceSymbol: "^TNX", label: "US 10Y Yield", type: "Rates" },
  { id: "us30y", sourceSymbol: "^TYX", label: "US 30Y Yield", type: "Rates" },
];

const EXTRA_SPECS: ExtraSpec[] = [
  // ETF price feeds are intentionally separate from official bond yields.
  { id: "tlt", providerSymbol: "TLT", assetClass: "etf", label: "TLT · 20+Y Treasury ETF", type: "Bond ETF" },
  { id: "ief", providerSymbol: "IEF", assetClass: "etf", label: "IEF · 7–10Y Treasury ETF", type: "Bond ETF" },
  { id: "shy", providerSymbol: "SHY", assetClass: "etf", label: "SHY · 1–3Y Treasury ETF", type: "Bond ETF" },
  { id: "tip", providerSymbol: "TIP", assetClass: "etf", label: "TIP · TIPS ETF", type: "Bond ETF" },
  { id: "sgov", providerSymbol: "SGOV", assetClass: "etf", label: "SGOV · 0–3M Treasury ETF", type: "Bond ETF" },
  { id: "usfr", providerSymbol: "USFR", assetClass: "etf", label: "USFR · Treasury floating-rate ETF", type: "Bond ETF" },
  { id: "tlh", providerSymbol: "TLH", assetClass: "etf", label: "TLH · 10–20Y Treasury ETF", type: "Bond ETF" },
  { id: "edv", providerSymbol: "EDV", assetClass: "etf", label: "EDV · Extended duration Treasury ETF", type: "Bond ETF" },
  { id: "zroz", providerSymbol: "ZROZ", assetClass: "etf", label: "ZROZ · 25+Y zero coupon Treasury ETF", type: "Bond ETF" },
  { id: "agg", providerSymbol: "AGG", assetClass: "etf", label: "AGG · US aggregate bond ETF", type: "Bond ETF" },
  { id: "govt", providerSymbol: "GOVT", assetClass: "etf", label: "GOVT · US Treasury ETF", type: "Bond ETF" },
  { id: "vgit", providerSymbol: "VGIT", assetClass: "etf", label: "VGIT · Intermediate Treasury ETF", type: "Bond ETF" },
  { id: "gldm", providerSymbol: "GLDM", assetClass: "etf", label: "GLDM Gold ETF", type: "Metal", benchmark: "gold" },
  { id: "nlr", providerSymbol: "NLR", assetClass: "etf", label: "NLR Nuclear Energy ETF", type: "Energy", benchmark: "spx" },
  { id: "ndx", providerSymbol: "QQQ", assetClass: "etf", label: "Nasdaq 100 · QQQ proxy", type: "Major Index", benchmark: "spx" },
  { id: "dow", providerSymbol: "DIA", assetClass: "etf", label: "Dow · DIA proxy", type: "Major Index", benchmark: "spx" },
  { id: "russell", providerSymbol: "IWM", assetClass: "etf", label: "Russell 2000 · IWM proxy", type: "Major Index", benchmark: "spx" },
  { id: "nikkei", providerSymbol: "EWJ", assetClass: "etf", label: "Japan Equities · EWJ proxy", type: "Major Index", benchmark: "spx" },
  { id: "kospi", providerSymbol: "EWY", assetClass: "etf", label: "Korea Equities · EWY proxy", type: "Major Index", benchmark: "spx" },
  { id: "hang-seng", providerSymbol: "EWH", assetClass: "etf", label: "Hong Kong Equities · EWH proxy", type: "Major Index", benchmark: "spx" },
  { id: "csi300", providerSymbol: "ASHR", assetClass: "etf", label: "China A-Shares · ASHR proxy", type: "Major Index", benchmark: "spx" },
  { id: "dax", providerSymbol: "EWG", assetClass: "etf", label: "Germany Equities · EWG proxy", type: "Major Index", benchmark: "spx" },
  { id: "eurostoxx", providerSymbol: "FEZ", assetClass: "etf", label: "Euro Stoxx 50 · FEZ proxy", type: "Major Index", benchmark: "spx" },
  { id: "ftse", providerSymbol: "EWU", assetClass: "etf", label: "UK Equities · EWU proxy", type: "Major Index", benchmark: "spx" },

  { id: "palladium", providerSymbol: "PALL", assetClass: "etf", label: "Palladium · PALL proxy", type: "Metal", benchmark: "gold" },
  { id: "platinum", providerSymbol: "PPLT", assetClass: "etf", label: "Platinum · PPLT proxy", type: "Metal", benchmark: "gold" },
  { id: "natgas", providerSymbol: "UNG", assetClass: "etf", label: "Natural Gas · UNG proxy", type: "Energy", benchmark: "wti" },

  { id: "smh", providerSymbol: "SMH", assetClass: "etf", label: "SMH Semiconductors", type: "AI / Semis", benchmark: "ndx" },
  { id: "botz", providerSymbol: "BOTZ", assetClass: "etf", label: "BOTZ Robotics & AI", type: "AI / Semis", benchmark: "ndx" },
  { id: "aiq", providerSymbol: "AIQ", assetClass: "etf", label: "AIQ Artificial Intelligence", type: "AI / Semis", benchmark: "ndx" },
  { id: "igv", providerSymbol: "IGV", assetClass: "etf", label: "IGV Software", type: "AI / Semis", benchmark: "ndx" },
  { id: "chat", providerSymbol: "CHAT", assetClass: "etf", label: "CHAT Generative AI", type: "AI / Semis", benchmark: "ndx" },
  { id: "avgo", providerSymbol: "AVGO", assetClass: "stocks", label: "Broadcom", type: "AI / Semis", benchmark: "ndx" },
  { id: "tsm", providerSymbol: "TSM", assetClass: "stocks", label: "TSMC", type: "AI / Semis", benchmark: "ndx" },
  { id: "asml", providerSymbol: "ASML", assetClass: "stocks", label: "ASML", type: "AI / Semis", benchmark: "ndx" },
  { id: "arm", providerSymbol: "ARM", assetClass: "stocks", label: "Arm", type: "AI / Semis", benchmark: "ndx" },
  { id: "mu", providerSymbol: "MU", assetClass: "stocks", label: "Micron", type: "AI / Semis", benchmark: "ndx" },
  { id: "mrvl", providerSymbol: "MRVL", assetClass: "stocks", label: "Marvell", type: "AI / Semis", benchmark: "ndx" },
  { id: "orcl", providerSymbol: "ORCL", assetClass: "stocks", label: "Oracle", type: "AI / Semis", benchmark: "ndx" },
  { id: "crwv", providerSymbol: "CRWV", assetClass: "stocks", label: "CoreWeave", type: "AI / Semis", benchmark: "ndx" },
  { id: "pltr", providerSymbol: "PLTR", assetClass: "stocks", label: "Palantir", type: "AI / Semis", benchmark: "ndx" },

  { id: "xlk", providerSymbol: "XLK", assetClass: "etf", label: "XLK Technology", type: "Sector", benchmark: "spx" },
  { id: "xlf", providerSymbol: "XLF", assetClass: "etf", label: "XLF Financials", type: "Sector", benchmark: "spx" },
  { id: "xle", providerSymbol: "XLE", assetClass: "etf", label: "XLE Energy", type: "Sector", benchmark: "spx" },
  { id: "xli", providerSymbol: "XLI", assetClass: "etf", label: "XLI Industrials", type: "Sector", benchmark: "spx" },
  { id: "xly", providerSymbol: "XLY", assetClass: "etf", label: "XLY Discretionary", type: "Sector", benchmark: "spx" },
  { id: "rspd", providerSymbol: "RSPD", assetClass: "etf", label: "RSPD Equal-weight discretionary", type: "Sector", benchmark: "xly" },
  { id: "rsps", providerSymbol: "RSPS", assetClass: "etf", label: "RSPS Equal-weight staples", type: "Sector", benchmark: "xlp" },
  { id: "xlp", providerSymbol: "XLP", assetClass: "etf", label: "XLP Staples", type: "Sector", benchmark: "spx" },
  { id: "xlv", providerSymbol: "XLV", assetClass: "etf", label: "XLV Healthcare", type: "Sector", benchmark: "spx" },
  { id: "xlu", providerSymbol: "XLU", assetClass: "etf", label: "XLU Utilities", type: "Sector", benchmark: "spx" },
  { id: "xlb", providerSymbol: "XLB", assetClass: "etf", label: "XLB Materials", type: "Sector", benchmark: "spx" },
  { id: "xlre", providerSymbol: "XLRE", assetClass: "etf", label: "XLRE Real Estate", type: "Sector", benchmark: "spx" },
  { id: "xlc", providerSymbol: "XLC", assetClass: "etf", label: "XLC Communication", type: "Sector", benchmark: "spx" },

  { id: "iwf", providerSymbol: "IWF", assetClass: "etf", label: "Russell 1000 Growth · IWF", type: "Major Index", benchmark: "spx" },
  { id: "iwd", providerSymbol: "IWD", assetClass: "etf", label: "Russell 1000 Value · IWD", type: "Major Index", benchmark: "spx" },
  { id: "kre", providerSymbol: "KRE", assetClass: "etf", label: "Regional Banks · KRE", type: "Credit / Risk", benchmark: "spx" },
  { id: "bkln", providerSymbol: "BKLN", assetClass: "etf", label: "Senior Loans · BKLN", type: "Credit / Risk", benchmark: "hyg" },
  { id: "hyg", providerSymbol: "HYG", assetClass: "etf", label: "High Yield Credit · HYG", type: "Credit / Risk", benchmark: "spx" },
  { id: "lqd", providerSymbol: "LQD", assetClass: "etf", label: "Investment Grade Credit · LQD", type: "Credit / Risk", benchmark: "spx" },
  { id: "jnk", providerSymbol: "JNK", assetClass: "etf", label: "High Yield Credit · JNK", type: "Credit / Risk", benchmark: "spx" },
  { id: "vixy", providerSymbol: "VIXY", assetClass: "etf", label: "VIX Futures · VIXY proxy", type: "Credit / Risk" },

  // SPCX is SpaceX's June 2026 publicly listed common equity, NOT an ETF/SPAC proxy.
  { id: "spcx", providerSymbol: "SPCX", assetClass: "stocks", label: "SpaceX Class A · SPCX", type: "US Stock", benchmark: "spx" },
  ...ADDITIONAL_US_STOCKS.map(item=>({
   id:item.monitorId,providerSymbol:item.providerSymbol,assetClass:"stocks" as const,
   label:item.company,type:"US Stock" as const,benchmark:"spx",
  })),
  { id: "ipo", providerSymbol: "IPO", assetClass: "etf", label: "Renaissance IPO ETF", type: "IPO / New Issue", benchmark: "spx" },

  { id: "aud", providerSymbol: "FXA", assetClass: "etf", label: "Australian Dollar · FXA proxy", type: "FX" },
  { id: "jpy", providerSymbol: "FXY", assetClass: "etf", label: "Japanese Yen · FXY proxy", type: "FX" },
  { id: "chf", providerSymbol: "FXF", assetClass: "etf", label: "Swiss Franc · FXF proxy", type: "FX" },
  { id: "cnh", providerSymbol: "CYB", assetClass: "etf", label: "Chinese Yuan · CYB proxy", type: "FX" },

  { id: "btc-proxy", providerSymbol: "IBIT", assetClass: "etf", label: "Bitcoin · IBIT proxy", type: "Crypto", benchmark: "spx" },
  { id: "eth", providerSymbol: "ETHA", assetClass: "etf", label: "Ether · ETHA proxy", type: "Crypto", benchmark: "spx" },
];

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function parseNumber(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[$,%]/g, "").replace(/,/g, "").trim();
  if (!cleaned || cleaned === "--" || cleaned === "N/A") return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function fetchNasdaqHistory(spec: ExtraSpec, options?:{revalidate:number;signal:AbortSignal}): Promise<RawSeries> {
  const expected=expectedHomeEtfSession(new Date());
  if(!expected)throw Error("US session unavailable");
  const range=nasdaqCompletedSessionRange(expected,HISTORY_DAYS);
  const endpoint = `https://api.nasdaq.com/api/quote/${encodeURIComponent(spec.providerSymbol)}/historical?assetclass=${spec.assetClass}&fromdate=${range.from}&todate=${range.to}&limit=260`;
  const response = await fetch(endpoint, {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36",
      accept: "application/json, text/plain, */*",
      origin: "https://www.nasdaq.com",
      referer: "https://www.nasdaq.com/market-activity/",
    },
    next: { revalidate: options?.revalidate??EXTRA_REVALIDATE },
    signal: options?AbortSignal.any([options.signal,AbortSignal.timeout(8500)]):AbortSignal.timeout(8500),
  });
  if (!response.ok) throw new Error(`Nasdaq ${spec.providerSymbol} ${response.status}`);
  const payload = await response.json();
  if (payload?.status?.rCode !== 200) throw new Error(`Nasdaq ${spec.providerSymbol} unavailable`);
  const rows: Array<Record<string, string>> = payload?.data?.tradesTable?.rows || [];
  const points = rows.flatMap((row) => {
    const close = parseNumber(row.close);
    const open = parseNumber(row.open);
    const high = parseNumber(row.high);
    const low = parseNumber(row.low);
    const match = row.date?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (close === null || !match) return [];
    const time = Date.UTC(Number(match[3]), Number(match[1]) - 1, Number(match[2])) / 1000;
    if(!admitNasdaqSessionDay(time,expected)||(activeListingHistoryStart(spec.providerSymbol)??"")>new Date(time*1000).toISOString().slice(0,10))return [];
    return [{ time, close, open, high, low, volume: parseNumber(row.volume) }];
  }).sort((a, b) => a.time - b.time).slice(-300);
  return {
    id: spec.id,
    symbol: spec.providerSymbol,
    label: spec.label,
    type: spec.type,
    benchmark: spec.benchmark || null,
    points,
    sourceName: `Nasdaq official ${spec.assetClass} history`,
    sourceUrl: `https://www.nasdaq.com/market-activity/${spec.assetClass === "stocks" ? "stocks" : spec.assetClass}/${spec.providerSymbol.toLowerCase()}/historical`,
    frequency: "daily",
  };
}

async function fetchFredSeries(spec: FredSpec): Promise<RawSeries> {
  // The authenticated endpoint is preferred for Treasury yields; other series
  // retain the existing public CSV reader. Never log an API key or request URL.
  if (spec.id in NOMINAL_TREASURY_TENORS || ["VIXCLS", "VXNCLS"].includes(spec.seriesId)) {
    const api = await readFredSeries(spec.seriesId, { limit: ["VIXCLS", "VXNCLS"].includes(spec.seriesId) ? 320 : 260 });
    if (api.state === "ready" && api.observations.length) {
      const points = api.observations.map((observation) => ({
        time: Date.parse(observation.date + "T00:00:00Z") / 1000,
        close: observation.value,
      })).sort((left, right) => left.time - right.time);
      return { id: spec.id, symbol: spec.seriesId, label: spec.label,
        type: spec.type ?? "Rates", benchmark: null, points,
        sourceName: spec.sourceName ?? "Federal Reserve Economic Data",
        sourceUrl: api.sourceUrl, frequency: "daily" };
    }
    if (api.state !== "unconfigured") {
      console.warn(JSON.stringify({ event: "market_monitor_fred_api_fallback", seriesId: spec.seriesId, reason: api.note }));
    }
  }
  const endpoint = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + encodeURIComponent(spec.seriesId);
  // Volatility is published with a daily source lag; minimise *additional*
  // reader cache lag when the next VIX/VXN close actually becomes available.
  const volSeries=spec.seriesId==="VIXCLS"||spec.seriesId==="VXNCLS";
  const response = await fetch(endpoint, { next: { revalidate: volSeries ? 30 * 60 : 60 * 60 * 6 }, headers: { "user-agent": "Alchemy Live Desk" }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("FRED " + spec.seriesId + " " + response.status);
  const lines = (await response.text()).split(/\r?\n/).slice(1);
  const points = lines.flatMap((line) => {
    const [date, raw] = line.split(",");
    const close = parseNumber(raw);
    const time = Date.parse(date + "T00:00:00Z") / 1000;
    return close == null || !Number.isFinite(time) ? [] : [{ time, close }];
  }).slice(-300);
  return {
    id: spec.id, symbol: spec.seriesId, label: spec.label,
    type: spec.type ?? "Rates", benchmark: null, points,
    sourceName: spec.sourceName ?? "Federal Reserve Economic Data",
    sourceUrl: "https://fred.stlouisfed.org/series/" + spec.seriesId,
    frequency: "daily",
  };
}

/** Two official volatility histories, cached independently of the large market tape.
 * No new scheduler, premium entitlement, canonical write or public raw history. */
export const loadVolatilityAnchors = unstable_cache(async () => {
  const warning=(seriesId:string,error:unknown):null=>{
    // Failure is visible as unavailable on the card; emit diagnosable metadata
    // without exposing API credentials or falsely promoting stale values.
    console.warn(JSON.stringify({event:"bluebelly_volatility_source_unavailable",seriesId,
      reason:error instanceof Error?error.name:"UNKNOWN"}));
    return null;
  };
  return Promise.all([
    fetchFredSeries({ id: "vix", seriesId: "VIXCLS", label: "S&P 500 implied volatility", type: "Credit / Risk", sourceName: "Cboe via FRED" }).catch(err => warning("VIXCLS",err)),
    fetchFredSeries({ id: "vxn", seriesId: "VXNCLS", label: "Nasdaq-100 implied volatility", type: "Credit / Risk", sourceName: "Cboe via FRED" }).catch(err => warning("VXNCLS",err)),
  ]);
}, ["bluebelly-institutional-volatility-anchors-v2"], { revalidate: 3600 });
async function fetchGoldSpotSeries(): Promise<RawSeries> {
  const historyResponse = await fetch("https://xaus.com/api/v1/history", {
    headers: { accept: "application/json", "user-agent": "Alchemy Live Desk" },
    next: { revalidate: 60 * 60 * 6 },
  });
  if (!historyResponse.ok) throw new Error(`XAUS XAUUSD history ${historyResponse.status}`);

  const historyPayload = await historyResponse.json();
  const historyRows: Array<Record<string, unknown>> = Array.isArray(historyPayload?.points)
    ? historyPayload.points
    : [];
  const points: MarketMonitorPoint[] = historyRows.flatMap((row) => {
    const close = parseNumber(row.c);
    const high = parseNumber(row.h);
    const low = parseNumber(row.l);
    const time = typeof row.d === "string" ? Date.parse(`${row.d}T00:00:00Z`) / 1000 : NaN;
    return close == null || !Number.isFinite(time) ? [] : [{ time, close, high, low }];
  }).sort((a, b) => a.time - b.time).slice(-64);

  // Overlay a current cash spot observation only when its own timestamp is fresh.
  // XAUS documents the data_state/as_of contract and serves history separately,
  // so an upstream spot outage can degrade to the latest cash close without
  // ever substituting GLD.
  try {
    const freshnessBucket = Math.floor(Date.now() / (5 * 60 * 1000));
    const spotResponse = await fetch(
      `https://xaus.com/api/v1/spot?compact=1&fresh=${freshnessBucket}`,
      {
        headers: { accept: "application/json", "user-agent": "Alchemy Live Desk" },
        cache: "no-store",
      },
    );
    if (spotResponse.ok) {
      const spot = await spotResponse.json();
      const price = parseNumber(spot?.spot_usd_oz);
      const state = spot?.data_state && typeof spot.data_state === "object"
        ? spot.data_state as Record<string, unknown>
        : null;
      const rawAsOf =
        (typeof state?.as_of === "string" ? state.as_of : null)
        ?? (typeof spot?.price_as_of === "string" ? spot.price_as_of : null)
        ?? (typeof spot?.updated_at === "string" ? spot.updated_at : null);
      const spotTime = rawAsOf ? Date.parse(rawAsOf) / 1000 : NaN;
      const ageSeconds = Number.isFinite(spotTime) ? Date.now() / 1000 - spotTime : Infinity;
      const status = typeof state?.status === "string" ? state.status : null;

      if (
        price != null
        && Number.isFinite(spotTime)
        && status !== "unavailable"
        && ageSeconds >= -300
        && ageSeconds <= 30 * 60
      ) {
        const spotDay = new Date(spotTime * 1000).toISOString().slice(0, 10);
        const existingIndex = points.findIndex(
          (point) => new Date(point.time * 1000).toISOString().slice(0, 10) === spotDay,
        );
        if (existingIndex >= 0) {
          points[existingIndex] = { ...points[existingIndex], time: spotTime, close: price };
        } else {
          points.push({ time: spotTime, close: price });
          points.sort((a, b) => a.time - b.time);
        }
      }
    }
  } catch {
    // History remains a valid cash-market fallback. Do not replace it with GLD.
  }

  if (points.length < 2) throw new Error("XAUS XAUUSD returned insufficient cash history");
  return {
    id: "gold",
    symbol: "XAUUSD",
    label: "Gold Cash · XAU/USD",
    type: "Metal",
    benchmark: null,
    points: points.slice(-64),
    sourceName: "XAUS XAU/USD cash",
    sourceUrl: "https://xaus.com/api/",
    frequency: "daily",
  };
}

async function fetchBitcoinSpotSeries(): Promise<RawSeries> {
  const end = Math.floor(Date.now() / 1000);
  const start = end - 35 * 86400;
  const endpoint = `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`;
  const response = await fetch(endpoint, {
    headers: { accept: "application/json", "user-agent": "Alchemy Live Desk" },
    next: { revalidate: 300 },
  });
  if (!response.ok) throw new Error(`Coinbase BTC-USD ${response.status}`);
  const rows = await response.json();
  const points: MarketMonitorPoint[] = Array.isArray(rows) ? rows.flatMap((row: unknown) => {
    if (!Array.isArray(row) || row.length < 5) return [];
    const time = parseNumber(row[0]);
    const low = parseNumber(row[1]);
    const high = parseNumber(row[2]);
    const open = parseNumber(row[3]);
    const close = parseNumber(row[4]);
    return time == null || close == null ? [] : [{ time, close, open, high, low }];
  }).sort((a: MarketMonitorPoint, b: MarketMonitorPoint) => a.time - b.time) : [];
  if (points.length < 2) throw new Error("Coinbase BTC-USD returned insufficient candles");
  return {
    id: "btc",
    symbol: "BTCUSD",
    label: "Bitcoin Spot · BTC/USD",
    type: "Crypto",
    benchmark: "spx",
    points,
    sourceName: "Coinbase Exchange BTC-USD spot",
    sourceUrl: "https://exchange.coinbase.com/trade/BTC-USD",
    frequency: "daily",
  };
}

// Retain the pre-expansion cross-asset cache and its existing refresh cadence.
const BASELINE_US_EXTRAS=new Set(["ADBE","CI","CVS","CF","XOM","CVX","GRAB","BWXT","OKLO","SMR","PWR","ENPH","MAA","TOL","PHM","INVH","ESS","CPT","AMH","NVR","JLL","CBRE","RKT"]);
const EXPANDED_SYMBOLS=new Set([...ADDITIONAL_US_STOCKS.filter(x=>!BASELINE_US_EXTRAS.has(x.ticker)).map(x=>x.providerSymbol),"SGOV","USFR","TLH","EDV","ZROZ","AGG","GOVT","VGIT","GLDM","NLR"]);
const EXPANDED_SPECS=EXTRA_SPECS.filter(spec=>EXPANDED_SYMBOLS.has(spec.providerSymbol));
const preferredEtfSet=new Set<string>(PREFERRED_US_ETFS);
const preferredEquityPrimary=preferUsEquitySecondaryPrimary;
const extraBySymbol=new Map(EXTRA_SPECS.map(s=>[s.providerSymbol,s]));
const secondaryPrimarySpec=async(spec:ExtraSpec,options?:{revalidate:number;signal:AbortSignal}):Promise<RawSeries>=>{
 if(!preferredEtfSet.has(spec.providerSymbol)&&!preferredEquityPrimary(spec.providerSymbol))return fetchNasdaqHistory(spec,options);
 const signal=options?.signal??AbortSignal.timeout(8500);
 const result=preferredEquityPrimary(spec.providerSymbol)
  ?await fetchUsEquityCanaryHistory(spec.providerSymbol,new Date(),signal,fetch,options?.revalidate??EXTRA_REVALIDATE)
  :await fetchUsRepairHistory(spec.providerSymbol,new Date(),signal,fetch,options?.revalidate??EXTRA_REVALIDATE);
 return {id:spec.id,symbol:spec.providerSymbol,label:spec.label,type:spec.type,benchmark:spec.benchmark??null,frequency:"daily",currency:"USD",...result};
};
const loadExtrasForSession = cacheMarketPayload(async (session:string|null) => {
  void session;
  const extraRows = await mapLimit(EXTRA_SPECS.filter(spec=>!EXPANDED_SYMBOLS.has(spec.providerSymbol)), 10, async (spec) => {
    try { return await secondaryPrimarySpec(spec); } catch { return null; }
  });
  const [fredRateRows, treasuryCurve] = await Promise.all([
    Promise.all(FRED_RATE_SPECS.map(async (spec) => {
      try { return await fetchFredSeries(spec); }
      catch (error) {
        console.warn(JSON.stringify({ event: "market_monitor_fred_csv_failed", seriesId: spec.seriesId, error: error instanceof Error ? error.message : "UNAVAILABLE" }));
        return null;
      }
    })),
    fetchTreasuryNominalCurve(),
  ]);
  // Compare source observation dates, never HTTP fetch timestamps. A newer
  // official Treasury observation replaces stale FRED; same-day FRED wins.
  const rateRows = FRED_RATE_SPECS.map((spec, index) => {
    const fred = fredRateRows[index];
    if (!(spec.id in NOMINAL_TREASURY_TENORS)) return fred;
    const points = treasuryCurve.series[spec.id as NominalTreasuryMonitorId].map((point) => ({
      time: Date.parse(point.date + "T00:00:00Z") / 1000, close: point.yieldPercent,
    }));
    const tenor = spec.id === "us2y" ? "2Y" : spec.id.replace(/^us/, "").replace(/-fred$/, "").toUpperCase();
    const official: RawSeries | null = points.length ? {
      id: spec.id, symbol: "US" + tenor,
      label: spec.label.replace(" · FRED", " · Treasury"),
      type: "Rates", benchmark: null, points,
      sourceName: "U.S. Department of the Treasury",
      sourceUrl: treasuryCurve.sourceUrl, frequency: "daily",
      sourceUpdatedAt: treasuryCurve.series[spec.id as NominalTreasuryMonitorId].at(-1)?.sourceUpdatedAt ?? null,
    } : null;
    const selected = official && (official.points.at(-1)?.time ?? -1) > (fred?.points.at(-1)?.time ?? -1)
      ? official : fred ?? official;
    console.info(JSON.stringify({ event: "market_monitor_treasury_tenor", tenor: spec.seriesId,
      source: selected?.sourceName ?? "UNAVAILABLE",
      observationDate: selected?.points.at(-1)?.time ? new Date(selected.points.at(-1)!.time * 1000).toISOString().slice(0, 10) : null,
      treasuryFeedStatus: treasuryCurve.status, treasuryWarning: treasuryCurve.warning }));
    return selected;
  });
  const creditRows = await Promise.all(
    FRED_CREDIT_SPECS.map((spec) => fetchFredSeries(spec).catch(() => null)),
  );
  const globalRateRows = await Promise.all([
    fetchFredSeries({ id: "eur10y", seriesId: "IRLTLT01EZM156N", label: "Euro Area 10Y Yield · monthly" })
      .then((row) => ({ ...row, frequency: "monthly" as const }))
      .catch(() => null),
    fetchFredSeries({ id: "jp10y", seriesId: "IRLTLT01JPM156N", label: "Japan 10Y Yield · monthly" })
      .then((row) => ({ ...row, frequency: "monthly" as const }))
      .catch(() => null),
  ]);
  const moveRow = await fetchBarchartMoveSnapshot()
    .then((snapshot): RawSeries | null => snapshot.state === "ready"
      ? {
          id: "move",
          symbol: snapshot.symbol,
          label: "ICE BofA MOVE Index",
          type: "Rates",
          benchmark: null,
          points: snapshot.points,
          sourceName: snapshot.sourceName,
          sourceUrl: snapshot.sourceUrl,
          frequency: "daily",
        }
      : null)
    .catch(() => null);
  return [...extraRows, ...rateRows, ...creditRows, ...globalRateRows, moveRow].filter((row): row is RawSeries => Boolean(row));
}, "alchemy-market-monitor-extras-v17-packed", EXTRA_REVALIDATE);
export const loadExtras=()=>loadExtrasForSession(expectedHomeEtfSession(new Date()));
// Request-driven only: independent cache, six-hour per-symbol provider TTL,
// hourly partial-cache retry, bounded concurrency and total batch budget.
// No new cron, no repeated full extended-history acquisition.
const loadExpandedEquities=cacheMarketPayload(async(session:string|null):Promise<RawSeries[]>=>{
 void session;
 const budget=AbortSignal.timeout(30000);
 const rows=await mapLimit(EXPANDED_SPECS,8,async spec=>{
  if(budget.aborted)return null;
  try{return await secondaryPrimarySpec(spec,{revalidate:21600,signal:budget});}catch{return null;}
 });
 return rows.filter((row):row is RawSeries=>row!==null);
},"bluebelly-expanded-daily-equities-v8-packed",3600);
// Bounded existing-source repair only. A cached batch shares its budget across
// requests and never invokes the whole equity roster or a separate scheduler.
const loadTargetedUsRepair=cacheMarketPayload(async(symbols:readonly string[],session:string)=>{
 const budget=AbortSignal.timeout(22000),now=new Date();
 if(expectedHomeEtfSession(now)!==session)return [];
 const rows=await mapLimit(symbols,6,async symbol=>{
  if(budget.aborted)return {symbol,ok:false as const,reason:"BATCH_BUDGET"};
  try{
   // Switched ETFs and equity canaries receive Nasdaq only if their first source is missing/behind.
   const result=preferredEtfSet.has(symbol)||preferredEquityPrimary(symbol)
     ?await fetchNasdaqHistory(extraBySymbol.get(symbol)!,{revalidate:3600,signal:budget})
     :(US_EQUITY_CANARY as readonly string[]).includes(symbol)
       ?await fetchUsEquityCanaryHistory(symbol,now,budget)
       :await fetchUsRepairHistory(symbol,now,budget);
   if(!result.points.length)throw Error("Secondary ETF history is behind expected session");
   return {...result,symbol,ok:true as const};
  }catch(error){
   return {symbol,ok:false as const,reason:repairFailureCode(error)};
  }
 });
 const failures=rows.filter(r=>!r.ok).map(r=>({symbol:r.symbol,reason:r.reason}));
 const observations=rows.filter(r=>r.ok);
 const dated=observations.map(r=>({symbol:r.symbol,day:new Date(r.points.at(-1)!.time*1000).toISOString().slice(0,10)}));
 console.info(JSON.stringify({event:"bb_us_repair_result",session,requested:symbols.length,recovered:dated.filter(r=>r.day===session),stillBehind:dated.filter(r=>r.day<session),failures}));
 return observations;
},"bluebelly-targeted-us-repair-v8-packed",3600);
const loadEuropeEquities=cacheMarketPayload(async():Promise<RawSeries[]>=>{
 const fetched=await mapLimit([...EUROPE_STOCKS,...ASIA_STOCKS],6,async (spec):Promise<RawSeries|null>=>{
  try{return await fetchEuropeanStockHistory(spec);}
  catch(error){
   console.warn(JSON.stringify({event:"bluebelly_eu_stock_source_unavailable",ticker:spec.ticker,
    reason:error instanceof Error?error.message.slice(0,110):"UNAVAILABLE"}));
   return null;
  }
 });
 return fetched.filter((row):row is RawSeries=>row!==null);
},"bluebelly-local-daily-shares-v3-packed",60*60*6);

export const loadCashAnchors = unstable_cache(async () => {
  const rows = await Promise.all([
    ...FRED_CASH_SPECS.map((spec) => fetchFredSeries(spec).catch(() => null)),
    fetchGoldSpotSeries().catch(() => null),
    fetchBitcoinSpotSeries().catch(() => null),
  ]);
  return rows.filter((row): row is RawSeries => Boolean(row));
}, ["alchemy-market-monitor-cash-anchors-v2"], { revalidate: 300 });

function baseRaw(spec: BaseSpec, series: MarketSeries): RawSeries {
  return {
    id: spec.id,
    symbol: series.symbol,
    label: spec.label,
    type: spec.type,
    benchmark: spec.benchmark || null,
    points: series.points.map((point) => ({ ...point })),
    sourceName: series.sourceName,
    sourceUrl: series.sourceUrl,
    frequency: "daily",
  };
}

function pct(points: MarketMonitorPoint[], sessions: number) {
  if (points.length <= sessions) return null;
  const last = points.at(-1)?.close;
  const prior = points.at(-(sessions + 1))?.close;
  if (typeof last !== "number" || typeof prior !== "number" || prior === 0) return null;
  return ((last / prior) - 1) * 100;
}

function rsiSeries(points: MarketMonitorPoint[], period = 14) {
  const closes = points.map((point) => point.close);
  const output: Array<number | null> = Array(closes.length).fill(null);
  if (closes.length <= period) return output;
  let gains = 0;
  let losses = 0;
  for (let index = 1; index <= period; index += 1) {
    const delta = closes[index] - closes[index - 1];
    gains += Math.max(delta, 0);
    losses += Math.max(-delta, 0);
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  output[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let index = period + 1; index < closes.length; index += 1) {
    const delta = closes[index] - closes[index - 1];
    avgGain = (avgGain * (period - 1) + Math.max(delta, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-delta, 0)) / period;
    output[index] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return output;
}

function latestRsi(points: MarketMonitorPoint[]) {
  return rsiSeries(points).at(-1) ?? null;
}

function latestStochRsi(points: MarketMonitorPoint[], period = 14) {
  const values = rsiSeries(points).filter((value): value is number => typeof value === "number");
  if (values.length < period) return null;
  const window = values.slice(-period);
  const current = window.at(-1)!;
  const low = Math.min(...window);
  const high = Math.max(...window);
  if (high === low) return 50;
  return ((current - low) / (high - low)) * 100;
}

function std(values: number[]) {
  if (values.length < 2) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function volPercentile(points: MarketMonitorPoint[]) {
  const returns = points.slice(1).map((point, index) => Math.log(point.close / points[index].close)).filter(Number.isFinite);
  if (returns.length < 45) return null;
  const windows: number[] = [];
  for (let index = 20; index <= returns.length; index += 1) {
    const value = std(returns.slice(index - 20, index));
    if (value != null) windows.push(value * Math.sqrt(252));
  }
  const sample = windows.slice(-120);
  const current = sample.at(-1);
  if (current == null || sample.length < 20) return null;
  return sample.filter((value) => value <= current).length / sample.length * 100;
}

function round(value: number | null, digits = 2) {
  return value == null || !Number.isFinite(value) ? null : Number(value.toFixed(digits));
}

function attentionBase(row: Omit<MarketMonitorRow, "attentionScore" | "hot" | "contradiction" | "tags">) {
  let score = 0;
  if (row.dayChange != null) score += Math.min(28, Math.abs(row.dayChange) * 8);
  if (row.change3d != null) score += Math.min(16, Math.abs(row.change3d) * 2.5);
  if (row.change5d != null) score += Math.min(12, Math.abs(row.change5d) * 1.5);
  if (row.gapChange != null) score += Math.min(10, Math.abs(row.gapChange) * 5);
  if (row.rsi != null) score += Math.max(0, Math.abs(row.rsi - 50) - 15) * 0.7;
  if (row.volPercentile != null && row.volPercentile > 70) score += (row.volPercentile - 70) * 0.35;
  if (row.relative5d != null) score += Math.min(10, Math.abs(row.relative5d) * 1.5);
  return Math.max(0, Math.min(100, Math.round(score)));
}

function formatDate(time: number | undefined) {
  return typeof time === "number" ? new Date(time * 1000).toISOString().slice(0, 10) : null;
}

function makeRows(rawSeries: RawSeries[]): MarketMonitorRow[] {
  const byRawId = new Map(rawSeries.map(series => [series.id, series]));
  const prelim = rawSeries.map((raw) => {
    const points = raw.points.filter((point) => Number.isFinite(point.close)).sort((a, b) => a.time - b.time);
    const last = points.at(-1);
    const previous = points.at(-2);
    const previousClose = previous?.close ?? null;
    const sessionOpen = last?.open ?? null;
    const identity=findStockIdentity(raw.symbol);
    const row = {
      id: raw.id,
      symbol: raw.symbol,
      label: raw.label,
      type: raw.type,
      benchmark: raw.benchmark,
      last: last?.close ?? null,
      previousClose,
      sessionOpen,
      dayChange: previousClose && last ? (last.close / previousClose - 1) * 100 : null,
      gapChange: previousClose && sessionOpen ? (sessionOpen / previousClose - 1) * 100 : null,
      change3d: pct(points, 3),
      change5d: pct(points, 5),
      rsi: latestRsi(points),
      stochRsi: latestStochRsi(points),
      screening: raw.frequency === "daily" && raw.sourceName.startsWith("Nasdaq official") &&
        raw.type !== "Rates" ? evaluateMarketSignals(points, (() => {
          const selected = raw.benchmark ? byRawId.get(raw.benchmark)?.points : null;
          const fallback = raw.benchmark === "spx" ? byRawId.get("spx-proxy")?.points : null;
          const lastTime = points.at(-1)?.time;
          return selected?.at(-1)?.time === lastTime ? selected :
            fallback?.at(-1)?.time === lastTime ? fallback : selected ?? null;
        })()) : null,
      emaScan: raw.frequency==="daily"?scanEquityEma(points,identity?.timeZone??(SCANNER_US_ETFS.has(raw.symbol)?"America/New_York":"UTC")):null,
      volPercentile: volPercentile(points),
      relative5d: null,
      asOf: formatDate(last?.time),
      frequency: raw.frequency,
      sourceName: raw.sourceName,
      sourceUrl: raw.sourceUrl,
      ...(raw.currency?{currency:raw.currency}:{}),
      ...(raw.sourceUpdatedAt ? { sourceUpdatedAt: raw.sourceUpdatedAt } : {}),
      // Crash phase needs ~6 months of genuine closes for these three public
      // series only; other monitors retain the compact 64-point payload.
      points: points.slice(["spx","nasdaq-comp","smh"].includes(raw.id)?-126:-64)
        .map((point) => ({ time: point.time, close: point.close })),
    } satisfies Omit<MarketMonitorRow, "attentionScore" | "hot" | "contradiction" | "tags">;
    return row;
  });
  const byId = new Map(prelim.map((row) => [row.id, row]));
  return prelim.map((row) => {
    const benchmark = row.benchmark ? byId.get(row.benchmark) : null;
    const relative5d = row.change5d != null && benchmark?.change5d != null ? row.change5d - benchmark.change5d : null;
    const withRelative = { ...row, relative5d };
    return {
      ...withRelative,
      dayChange: round(withRelative.dayChange),
      gapChange: round(withRelative.gapChange),
      change3d: round(withRelative.change3d),
      change5d: round(withRelative.change5d),
      rsi: round(withRelative.rsi, 1),
      stochRsi: round(withRelative.stochRsi, 1),
      volPercentile: round(withRelative.volPercentile, 0),
      relative5d: round(relative5d),
      attentionScore: attentionBase(withRelative),
      hot: false,
      contradiction: false,
      tags: [],
    } satisfies MarketMonitorRow;
  });
}

function move(row: MarketMonitorRow | undefined, key: "dayChange" | "change5d") {
  return row?.[key] ?? 0;
}

function buildContradictions(rows: MarketMonitorRow[]) {
  const by = new Map(rows.map((row) => [row.id, row]));
  const output: MarketContradiction[] = [];
  const add = (item: MarketContradiction | null) => { if (item) output.push(item); };

  const ndx = by.get("ndx");
  const soxx = by.get("soxx");
  if (ndx && soxx && Math.sign(move(ndx, "dayChange")) !== Math.sign(move(soxx, "dayChange")) && Math.abs(move(ndx, "dayChange") - move(soxx, "dayChange")) >= 1) {
    add({ id: "ndx-soxx", title: "Nasdaq and semis are diverging", detail: `NDX proxy ${move(ndx, "dayChange").toFixed(1)}% vs SOXX ${move(soxx, "dayChange").toFixed(1)}%.`, assets: ["ndx", "soxx"], priority: 72, researchQuestion: "Are semis leading or lagging the broader tech rally?" });
  }
  const spx = by.get("spx");
  const rsp = by.get("rsp");
  if (spx && rsp && Math.abs(move(spx, "change5d") - move(rsp, "change5d")) >= 1.5) {
    add({ id: "spx-rsp", title: "Headline index and equal weight are separating", detail: `SPX cash ${move(spx, "change5d").toFixed(1)}% over 5D vs RSP ${move(rsp, "change5d").toFixed(1)}%.`, assets: ["spx", "rsp"], priority: 68, researchQuestion: "Is the rally concentrated in mega-cap or broad-based?" });
  }
  const copper = by.get("copper");
  const china = by.get("csi300");
  const cnh = by.get("cnh");
  if (copper && china && Math.abs(move(copper, "change5d") - move(china, "change5d")) >= 3) {
    add({ id: "copper-china", title: "Copper is decoupling from China equities", detail: `Copper proxy ${move(copper, "change5d").toFixed(1)}% vs China A-shares ${move(china, "change5d").toFixed(1)}%.`, assets: ["copper", "csi300"], priority: 65, researchQuestion: "Is China demand slowing or copper facing supply pressure?" });
  }
  const gold = by.get("gold");
  const us10y = by.get("us10y");
  if (gold && us10y && move(gold, "change5d") > 1 && move(us10y, "change5d") > 2) {
    add({ id: "gold-yields", title: "Gold is rising with US yields", detail: `Gold spot ${move(gold, "change5d").toFixed(1)}% while the US 10Y yield level is also higher over 5D.`, assets: ["gold", "us10y"], priority: 62, researchQuestion: "What is overpowering the usual rate headwind for gold: sovereign demand, risk hedging, inflation or dollar weakness?" });
  }
  return output.sort((a, b) => b.priority - a.priority);
}

function buildResearchTriggers(rows: MarketMonitorRow[], contradictions: MarketContradiction[]) {
  const triggers: MarketResearchTrigger[] = contradictions.map((item) => ({
    id: `contradiction-${item.id}`,
    priority: item.priority,
    assets: item.assets,
    reason: item.title,
    researchQuestion: item.researchQuestion,
  }));
  for (const row of rows.filter((item) => item.attentionScore >= 65).sort((a, b) => b.attentionScore - a.attentionScore).slice(0, 12)) {
    triggers.push({
      id: `hot-${row.id}`,
      priority: Math.min(95, row.attentionScore),
      assets: [row.id],
      reason: `${row.label} has an Attention Score of ${row.attentionScore}${row.dayChange != null ? ` after a ${row.dayChange >= 0 ? "+" : ""}${row.dayChange.toFixed(1)}% daily move` : ""}.`,
      researchQuestion: `What changed in the verified fundamental, flow or positioning backdrop for ${row.label}, and does it alter an active Story?`,
    });
  }
  return triggers.sort((a, b) => b.priority - a.priority).slice(0, 18);
}

async function loadMarketMonitor(session:string|null): Promise<MarketMonitor> {
  void session;
  // Degrade independently: core market data, broad extras and cash anchors.
  // Cash anchors stay on their own short cache so headline prices can refresh
  // without re-fetching the full extras universe.
  const results = await Promise.allSettled([getMarketData(), loadExtras(), loadCashAnchors(),loadEuropeEquities(),loadVolatilityAnchors(),loadExpandedEquities(expectedHomeEtfSession(new Date())),readTreasuryLedger()]);
  
  const marketResult = results[0];
  const extrasResult = results[1];
  const cashResult = results[2];
  
  // Extract data or use empty fallbacks
  const market = marketResult.status === "fulfilled" ? marketResult.value : null;
  const extras = extrasResult.status === "fulfilled" ? extrasResult.value : [];
  const cashAnchors = cashResult.status === "fulfilled" ? cashResult.value : [];
  const euroResult=results[3];
  const europeanStocks=euroResult.status==="fulfilled"?euroResult.value:[];
  const expandedResult=results[5];
  const expandedStocks=expandedResult.status==="fulfilled"?expandedResult.value:[];
  const volResult=results[4];
  const divergenceRows=makeRows(volResult.status==="fulfilled"?volResult.value.filter((row):row is RawSeries=>row!==null):[]);
  if(euroResult.status==="rejected")console.warn(JSON.stringify({event:"bluebelly_eu_equities_unavailable"}));
  
  // Collect coverage gaps from failed branches
  const coverageGaps: string[] = [];
  if(expandedStocks.length<EXPANDED_SPECS.length)coverageGaps.push("Expanded equity/ETF coverage is partial: "+expandedStocks.length+"/"+EXPANDED_SPECS.length+" source series returned. Missing instruments remain unavailable.");
  
  // If getMarketData failed, record all base provider gaps
  if (marketResult.status === "rejected") {
    coverageGaps.push("Core market data providers (Nasdaq, Treasury, ECB, EIA) are temporarily unavailable.");
  } else if (market && market.limitation) {
    // Market data succeeded but has provider-level limitations
    coverageGaps.push(market.limitation);
  }
  
  // If loadExtras failed, record extras gap
  if (extrasResult.status === "rejected") {
    coverageGaps.push("Additional market series (Nasdaq extras, FRED rates) are temporarily unavailable.");
  }
  if (cashResult.status === "rejected") {
    coverageGaps.push("Direct cash/spot headline anchors are temporarily unavailable; headline cards will fail closed rather than use ETF proxies.");
  }
  
  // Build base rows from getMarketData if available
  const base: RawSeries[] = [];
  if (market) {
    const bySymbol = new Map(market.series.map((series) => [series.symbol, series]));
    for (const spec of BASE_SPECS) {
      const series = bySymbol.get(spec.sourceSymbol);
      if (series) {
        base.push(baseRaw(spec, series));
      }
    }
    
    // Add crack series if available
    for (const crack of market.cracks) {
      base.push({
        id: `crack-${crack.id}`,
        symbol: crack.id,
        label: crack.label,
        type: "Energy",
        benchmark: "wti",
        points: crack.points,
        sourceName: crack.sourceName,
        sourceUrl: crack.sourceUrl,
        frequency: "daily",
      });
    }
  }
  
  // Combine base (from getMarketData) and extras (from loadExtras)
  // If both branches failed, rows will be empty but not crash.
  const rawRows=[...base,...extras,...cashAnchors,...europeanStocks,...expandedStocks];
  const ledgerResult=results[6];
  if(ledgerResult.status==="fulfilled"){
    for(const item of ledgerResult.value){
      const i=rawRows.findIndex(r=>r.id===item.id);
      const current=i>=0?rawRows[i]:null;
      if(!preferLedgerSeries(current?.points??null,item.points))continue;
      const spec=FRED_RATE_SPECS.find(s=>s.id===item.id);
      if(!spec)continue;
      const tenor=item.id.replace(/^us/,"").replace(/-fred$/,"").toUpperCase();
      const replacement:RawSeries={id:item.id,symbol:"US"+tenor,label:spec.label.replace(" · FRED"," · Treasury"),type:"Rates",benchmark:null,frequency:"daily",points:item.points,sourceName:"U.S. Department of the Treasury",sourceUrl:item.sourceUrl,sourceUpdatedAt:item.sourceUpdatedAt};
      if(i>=0)rawRows[i]=replacement;else rawRows.push(replacement);
      console.info(JSON.stringify({event:"market_monitor_treasury_ledger_fallback",tenor:item.id,observationDate:new Date(item.points.at(-1)!.time*1000).toISOString().slice(0,10)}));
    }
  }
  const now=new Date(),expected=expectedHomeEtfSession(now);
  // Bounded aggregate, no additional provider requests and no raw prices/secrets.
  // Distinguishes upstream lag from successful source selection.
  if(expected){
    const primary=new Map<string,string>();
    for(const r of rawRows){if(!r.sourceName.startsWith("Nasdaq official")&&!r.sourceName.startsWith("Nasdaq historical")&&!r.sourceName.includes("Nasdaq"))continue;const identity=findStockIdentity(r.symbol);if(identity?.region!=="US")continue;const last=r.points.at(-1);if(!last)continue;const d=new Date(last.time*1000).toISOString().slice(0,10);if(d>(primary.get(r.symbol)??""))primary.set(r.symbol,d);}
    const dated=[...primary.values()];
    if(dated.length)console.info(JSON.stringify({event:"bluebelly_nasdaq_completed_session_health",expected,sourceDated:dated.length,latest:dated.filter(d=>d===expected).length,behind:dated.filter(d=>d<expected).length,newest:dated.sort().at(-1)??null}));
  }
  const homeTape=[{id:"spx-proxy",symbol:"SPY"},{id:"rsp",symbol:"RSP"},
    {id:"ndx",symbol:"QQQ"},{id:"smh",symbol:"SMH"},{id:"soxx",symbol:"SOXX"},
    {id:"gold-proxy",symbol:"GLD"},{id:"dxy",symbol:"UUP"}] as const;
  const sectorProviderFailures:string[]=[];
  const sectorTape=XL_FALLBACK_ETFS.map(symbol=>({id:symbol.toLowerCase(),symbol}));
  await Promise.all([...homeTape,...sectorTape].map(async spec=>{
    const index=rawRows.findIndex(row=>row.id===spec.id);
    const current=index<0?null:rawRows[index];
    const last=current?.points.at(-1)?.time;
    const day=last?new Date(last*1000).toISOString().slice(0,10):null;
    if(!expected||!homeHistoryNeedsRecovery(spec.symbol,current?.points??[],expected))return;
    try{
      const fallback=await fetchHomeEtfHistory(spec.symbol as HomeEtf,now);
      if(!canReplaceHomeHistory(spec.symbol,current?.points??[],fallback.points,expected)){
        if(day===expected)coverageGaps.push(spec.symbol+" long-history upgrade not verified for "+expected+".");
        return;
      }
      const replacement:RawSeries={
        id:spec.id,symbol:spec.symbol,label:current?.label??(spec.symbol==="GLD"?"Gold · GLD proxy":spec.symbol==="UUP"?"US Dollar · UUP proxy":spec.symbol),
        type:current?.type??(spec.symbol==="GLD"?"Metal":spec.symbol==="UUP"?"FX":(XL_FALLBACK_ETFS as readonly string[]).includes(spec.symbol)?"Sector":["SMH","SOXX"].includes(spec.symbol)?"AI / Semis":"Major Index"),
        benchmark:current?.benchmark??null,frequency:"daily",...fallback,
      };
      if(index<0)rawRows.push(replacement);else rawRows[index]=replacement;
    }catch{
      // A failed warm-up attempt must not downgrade an otherwise current price.
      if(day===expected){coverageGaps.push(spec.symbol+" long-history warm-up unavailable for "+expected+".");return;}
      if((XL_FALLBACK_ETFS as readonly string[]).includes(spec.symbol))sectorProviderFailures.push(spec.symbol);
      coverageGaps.push(spec.symbol+" daily history is behind expected US session "+expected+".");
    }
  }));
  if(expected){
    const bySymbol=new Map(rawRows.map(r=>[r.symbol,r]));
    const behind=new Set([...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS,...US_EQUITY_CANARY,...PREFERRED_US_EQUITIES].filter(symbol=>{
      const r=bySymbol.get(symbol),last=r?.points.at(-1);
      return !last||new Date(last.time*1000).toISOString().slice(0,10)<expected;
    }));
    const repair=planUsRecovery(behind);
    const recovered=repair.length?await loadTargetedUsRepair(repair,expected).catch(()=>[]):[];
    for(const result of recovered){
      const spec=extraBySymbol.get(result.symbol);
      const baseSpec=BASE_SPECS.find(s=>s.sourceSymbol===result.symbol);
      if(!spec&&!baseSpec)continue;
      const indices=rawRows.flatMap((row,i)=>row.symbol===result.symbol?[i]:[]);
      const date=new Date(result.points.at(-1)!.time*1000).toISOString().slice(0,10);
      if(date>expected||indices.some(i=>{const last=rawRows[i].points.at(-1);return !!last&&new Date(last.time*1000).toISOString().slice(0,10)>=date;}))continue;
      const {symbol,points,sourceName,sourceUrl}=result;
      const selected=spec??baseSpec!;
      const replacement:RawSeries={id:selected.id,symbol,label:selected.label,type:selected.type,benchmark:selected.benchmark??null,frequency:"daily",currency:"USD",points,sourceName,sourceUrl};
      if(indices.length)for(const i of indices)rawRows[i]={...replacement,id:rawRows[i].id,benchmark:rawRows[i].benchmark};
      else rawRows.push(replacement);
    }
    const currentSymbols=new Set(rawRows.filter(r=>{const last=r.points.at(-1);return !!last&&new Date(last.time*1000).toISOString().slice(0,10)===expected;}).map(r=>r.symbol));
    const pending=repair.filter(s=>!currentSymbols.has(s));
    if(pending.length)coverageGaps.push("Targeted US daily repair remains behind "+expected+": "+pending.join(", ")+".");
  }
  if(expected){
    const tape=[...homeTape,...sectorTape].map(spec=>{
      const row=rawRows.find(r=>r.id===spec.id),last=row?.points.at(-1);
      return {symbol:spec.symbol,day:last?new Date(last.time*1000).toISOString().slice(0,10):null,source:row?.sourceName??null};
    });
    console.info(JSON.stringify({event:"bluebelly_shared_tape_final_session_health",expected,latest:tape.filter(r=>r.day===expected).length,total:tape.length,behind:tape.filter(r=>r.day!==expected),current:tape.filter(r=>r.day===expected)}));
  }
  let rows = makeRows(rawRows);
  const contradictions = buildContradictions(rows);
  const contradictionIds = new Set(contradictions.flatMap((item) => item.assets));
  rows = rows.map((row) => {
    const tags: string[] = [];
    if (row.rsi != null && row.rsi < 30) tags.push("OVERSOLD");
    if (row.rsi != null && row.rsi > 70) tags.push("OVERBOUGHT");
    if (row.volPercentile != null && row.volPercentile >= 80) tags.push("HIGH VOL");
    if (row.gapChange != null && Math.abs(row.gapChange) >= 1) tags.push(row.gapChange > 0 ? "GAP UP" : "GAP DOWN");
    if (row.relative5d != null && Math.abs(row.relative5d) >= 2) tags.push(row.relative5d > 0 ? "OUTPERFORMING" : "LAGGING");
    if (contradictionIds.has(row.id)) tags.push("CONTRADICTION");
    const attentionScore = Math.min(100, row.attentionScore + (contradictionIds.has(row.id) ? 10 : 0));
    return { ...row, attentionScore, hot: attentionScore >= 65, contradiction: contradictionIds.has(row.id), tags };
  });
  
  // Combine all limitations: from market data + coverage gaps from failed branches
  const allLimitations = [
    market?.limitation,
    ...coverageGaps,
    "Nasdaq/ETF rows are verified daily-history readings, not streaming quotes. Last can therefore represent the latest completed session rather than an intraday price.",
    "Daily open/gap is shown only when the upstream history exposes an opening price.",
    "Euro-area and Japan long-yield fallbacks are monthly until a reliable daily official structured feed is connected; daily momentum fields remain unavailable for those rows.",
    "Daily headline anchors use direct cash/spot series where available. ETF rows such as SPY, GLD and IBIT remain separate proxies for secondary positioning/market-structure analysis.",
    "European and Asian local shares are sourced separately from unofficial Yahoo Finance daily history. Missing/late sessions remain unavailable, not 0% changes or US listing stand-ins. Local currencies must not be compared with USD without FX conversion.",
  ].filter((item): item is string => Boolean(item));
  
  return {
    updatedAt: new Date().toISOString(),
    rows,
    divergenceRows,
    sectorProviderFailures,
    breadth: market?.breadth ?? [],
    contradictions,
    researchTriggers: buildResearchTriggers(rows, contradictions),
    limitations: allLimitations,
  };
}

const getMarketMonitorForSession = cacheMarketPayload(loadMarketMonitor, "alchemy-cross-asset-market-monitor-v20-packed", 300);
export const getMarketMonitor=()=>getMarketMonitorForSession(expectedHomeEtfSession(new Date()));
