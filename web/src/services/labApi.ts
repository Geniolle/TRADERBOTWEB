import { API_HTTP_BASE_URL } from "../constants/config";

export type LabStatus =
  | "armed"
  | "open"
  | "gain"
  | "loss"
  | "timeout"
  | "not_filled";

export type LabParams = {
  stop_atr: number;
  reward_risk: number;
  entry_bars: number;
  timeout_bars: number;
  fee_percent: number;
};

export type LabStrategy = {
  key: string;
  name: string;
  rule: string;
  params: Array<keyof LabParams>;
};

export type LabOptions = {
  symbols: string[];
  timeframes: string[];
  defaults: LabParams;
  strategies: LabStrategy[];
  history: Array<{
    symbol: string;
    timeframe: string;
    candles: number;
    first: number;
    last: number;
  }>;
};

export type LabSummary = {
  setups: number;
  closed: number;
  not_filled: number;
  gains: number;
  losses: number;
  timeouts: number;
  ambiguous: number;
  hit_rate: number | null;
  positive_rate: number | null;
  breakeven_rate: number | null;
  average_gross_r: number | null;
  average_fee_r: number | null;
  average_net_r: number | null;
  total_net_r: number;
  maybe_luck: boolean;
  max_drawdown_r: number;
  worst_losing_streak: number;
};

export type LabIndicator = {
  key: string;
  group: string;
  label: string;
  verdict: "approved" | "cost_only" | "rejected" | "few_data" | "selected";
  train_count: number;
  test_count: number;
  train_gross_change: number | null;
  test_gross_change: number | null;
  train_net_r: number | null;
  test_net_r: number | null;
  hit_rate: number | null;
  profitable: boolean;
  maybe_luck: boolean;
};

export type LabBreakdownGroup = {
  title: string;
  rows: Array<{
    label: string;
    count: number;
    hit_rate: number | null;
    average_gross_r: number | null;
    average_net_r: number | null;
    few_data: boolean;
  }>;
};

export type LabReport = {
  candles: number;
  first_time: number;
  last_time: number;
  split_time: number;
  base: LabSummary;
  total: LabSummary;
  train: LabSummary;
  test: LabSummary;
  indicators: LabIndicator[];
  breakdown: LabBreakdownGroup[];
  curve: Array<{ time: number; total_r: number }>;
};

export type LabGridParam = Exclude<keyof LabParams, "fee_percent">;

export type LabSensitivity = {
  verdict: "passed" | "isolated" | "losing" | "few_data";
  axes: Array<{ param: LabGridParam; values: number[] }>;
  chosen: number[];
  neighbors: number;
  good_neighbors: number;
  good_cells: number;
  cells: Array<{ values: number[]; closed: number; average_net_r: number | null }>;
};

export type LabWalkForward = {
  verdict: "passed" | "decayed" | "losing" | "few_data";
  params: LabGridParam[];
  closed: number;
  train_net_r: number | null;
  test_net_r: number | null;
  total_net_r: number;
  efficiency: number | null;
  folds: Array<{
    test_start: number;
    test_end: number;
    chosen: number[] | null;
    train_net_r: number | null;
    closed: number;
    test_net_r: number | null;
    total_net_r: number;
  }>;
};

export type LabBootstrap = {
  verdict: "passed" | "fragile" | "losing" | "few_data";
  closed: number;
  paths: number;
  block: number;
  average_net_r: number | null;
  history_drawdown_r: number | null;
  median_drawdown_r: number | null;
  drawdown_95_r: number | null;
  profit_chance: number | null;
  final_5_r: number | null;
  final_50_r: number | null;
  final_95_r: number | null;
};

export type LabRobustness = {
  passed: boolean;
  sensitivity: LabSensitivity;
  walk_forward: LabWalkForward;
  bootstrap: LabBootstrap;
};

export type LabFeatures = Record<string, number | null>;

export type LabTrade = {
  id: number;
  side: "buy" | "sell";
  status: LabStatus;
  trigger_time: number;
  armed_at: number;
  entry: number;
  stop: number;
  target: number;
  fill_time: number | null;
  fill_price: number | null;
  exit_time: number | null;
  exit_price: number | null;
  bars: number | null;
  gross_r: number | null;
  fee_r: number | null;
  net_r: number | null;
  mfe_r: number;
  mae_r: number;
  ambiguous: boolean;
  zone: [number, number] | null;
  impulse: {
    start_time: number;
    start_price: number;
    end_time: number;
    end_price: number;
  } | null;
  features: LabFeatures;
  reading: { path: string; against: string[]; in_favor: string[] };
};

export type LabTradeList = { total: number; items: LabTrade[] };

export type LabCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  ema9: number | null;
  ema21: number | null;
  ema200: number | null;
};

/** Uma vela entre o gatilho e a saída. close_r: distância do fechamento até a entrada. */
export type LabEvolutionStep = { time: number; close_r: number; features: LabFeatures };

export type LabTradeChart = {
  trade: LabTrade;
  exit_features: LabFeatures | null;
  evolution: LabEvolutionStep[];
  candles: LabCandle[];
};

export type LabLive = { available: boolean; trades: LabTrade[] };

export type LabCompareRow = {
  strategy: string;
  name: string;
  timeframe: string;
  closed: number;
  ambiguous: number;
  positive_rate: number | null;
  maybe_luck: boolean;
  average_gross_r: number | null;
  average_net_r: number | null;
  train_net_r: number | null;
  test_net_r: number | null;
};

export function labPath(
  path: string,
  query: Record<string, string | number | undefined> = {},
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return `/lab${path}${text ? `?${text}` : ""}`;
}

export async function fetchLab<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_HTTP_BASE_URL}${path}`, { signal });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      detail?: unknown;
    } | null;
    throw new Error(
      typeof body?.detail === "string"
        ? body.detail
        : `O servidor respondeu com erro ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}
