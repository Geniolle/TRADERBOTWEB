// C:\\TraderBotWeb\\web\\src\\hooks\\useChartDerivedData.ts

import { useMemo } from "react";

import { CHART_STRATEGY_HIGHLIGHT_MIN_SCORE } from "../constants/config";
import type {
  CandleCoverageMeta,
  CandleItem,
  CandleTickState,
  FeedDiagnostics,
  RunCaseItem,
  RunDetailsResponse,
} from "../types/trading";
import { getCaseAccentColor } from "../utils/chart";
import {
  formatBooleanLike,
  formatDateTime,
  formatMaybeNumber,
  formatUtcDateTime,
  parsePrice,
} from "../utils/format";
import type { ChartCoordinateProjector } from "./useCandlestickChart";

export type OverlayLine = {
  id: string;
  label?: string;
  value: number;
  top: number;
  color: string;
  dashed?: boolean;
  showBadge?: boolean;
};

export type OverlayMarker = {
  id: string;
  label: string;
  price: number;
  left: number;
  top: number;
  color: string;
  timeLabel: string;
};

export type OverlayBox = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fill: string;
  borderColor: string;
  borderWidth?: number;
  dashed?: boolean;
  label?: string;
  labelColor?: string;
  labelBackground?: string;
};

export type OverlayCircle = {
  id: string;
  left: number;
  top: number;
  radius: number;
  color: string;
  borderColor?: string;
  borderWidth?: number;
  dashed?: boolean;
  label?: string;
  labelColor?: string;
  labelBackground?: string;
};

export type OverlaySegment = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width?: number;
  dashed?: boolean;
  label?: string;
  labelColor?: string;
  labelBackground?: string;
};

export type OverlayText = {
  id: string;
  left: number;
  top: number;
  text: string;
  color: string;
  background: string;
  borderColor?: string;
};

export type ChartOverlaySet = {
  markers: OverlayMarker[];
  lines: OverlayLine[];
  boxes: OverlayBox[];
  circles: OverlayCircle[];
  segments: OverlaySegment[];
  texts: OverlayText[];
};

type UseChartDerivedDataParams = {
  candles: CandleItem[];
  coverageMeta: CandleCoverageMeta | null;
  runDetails: RunDetailsResponse | null;
  selectedCaseId: string;
  chartSize: {
    width: number;
    height: number;
  };
  chartProjector: ChartCoordinateProjector;
  effectiveChartSymbol: string;
  effectiveChartTimeframe: string;
  lastCandleTick: CandleTickState;
  marketStrategyCards: Array<{
    id: string;
    title: string;
    score: number;
  }>;
};

type UseChartDerivedDataResult = {
  feedDiagnostics: FeedDiagnostics;
  overlays: ChartOverlaySet;
  legendCloseColor: string;
  pullbackSignal: PullbackSignal | null;
};

type CaseMetadata = Record<string, unknown>;

type ExtendedRunCaseItem = RunCaseItem & {
  trigger_candle_time?: string | null;
  metadata?: CaseMetadata;
};

type ContextualStrategyCard = {
  id: string;
  title: string;
  score: number;
  summary?: string;
  status?: string;
  factors?: unknown[];
};

// Sessão de simulação abre a partir deste score, em vela já fechada.
export const SIMULATION_SCORE_THRESHOLD = 90;

export type PullbackSignal = {
  key: string;
  symbol: string;
  timeframe: string;
  strategyKey: string;
  side: "buy" | "sell";
  score: number;
  triggerOpenTime: string;
  entry: number;
  stop: number;
  target: number;
  context: { summary: string; status: string; factors: unknown[] };
};

type CandleMeta = {
  openTime: string;
  closeTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

type OverlayProjector = {
  xFromTime: (value: string | null | undefined) => number | null;
  yFromPrice: (price: number | null | undefined) => number | null;
};

function createEmptyChartOverlays(): ChartOverlaySet {
  return {
    markers: [],
    lines: [],
    boxes: [],
    circles: [],
    segments: [],
    texts: [],
  };
}

function isFiniteCoordinate(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function calculateEMA(values: number[], period: number): number | null {
  if (values.length < period) return null;

  const multiplier = 2 / (period + 1);
  let average =
    values.slice(0, period).reduce((acc, value) => acc + value, 0) / period;

  for (let index = period; index < values.length; index += 1) {
    average = (values[index] - average) * multiplier + average;
  }

  return average;
}

function getBestContextualStrategy(
  marketStrategyCards: ContextualStrategyCard[],
): ContextualStrategyCard | null {
  const eligible = marketStrategyCards
    .filter(
      (item) =>
        Number.isFinite(item.score) &&
        Number(item.score) >= CHART_STRATEGY_HIGHLIGHT_MIN_SCORE,
    )
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      return a.title.localeCompare(b.title, "pt-PT");
    });

  return eligible[0] ?? null;
}

function clampWithinChart(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getTopTagPlacement(params: {
  anchorX: number;
  chartWidth: number;
  tagWidth: number;
}): {
  left: number;
  top: number;
  connectorX: number;
  connectorY: number;
} {
  const { anchorX, chartWidth, tagWidth } = params;
  const horizontalPadding = 10;
  const top = 12;
  const connectorY = top + 28;
  const maxLeft = Math.max(
    horizontalPadding,
    chartWidth - tagWidth - horizontalPadding,
  );
  const left = clampWithinChart(
    anchorX - tagWidth / 2,
    horizontalPadding,
    maxLeft,
  );

  return {
    left,
    top,
    connectorX: left + tagWidth / 2,
    connectorY,
  };
}

function buildSelectedCaseOverlays(params: {
  selectedCase: ExtendedRunCaseItem;
  candleMeta: CandleMeta[];
  runStrategyKey: string;
  projector: OverlayProjector;
}): ChartOverlaySet {
  const { selectedCase, runStrategyKey, projector } = params;

  const metadata = (selectedCase.metadata ?? {}) as CaseMetadata;
  const selectedCaseStrategyKey =
    typeof metadata.strategy_key === "string" && metadata.strategy_key.trim()
      ? metadata.strategy_key.trim().toLowerCase()
      : runStrategyKey.trim().toLowerCase();

  const ffFdOutsideTime =
    typeof metadata.previous_candle_time === "string"
      ? metadata.previous_candle_time
      : selectedCase.trigger_candle_time ?? selectedCase.trigger_time ?? null;

  const ffFdConfirmationTime =
    typeof metadata.confirmation_candle_time === "string"
      ? metadata.confirmation_candle_time
      : selectedCase.entry_time ?? null;

  const ffFdSide =
    typeof metadata.side === "string" ? metadata.side.trim().toLowerCase() : "";

  const ffFdOutsidePrice =
    parsePrice(selectedCase.trigger_price) ?? parsePrice(selectedCase.entry_price);

  const ffFdConfirmationPrice = parsePrice(selectedCase.entry_price);

  const markerDefs: Array<{
    id: string;
    label: string;
    color: string;
    time: string | null;
    price: number | null;
  }> = [
    {
      id: "trigger",
      label: "TRG",
      color: "#7c3aed",
      time: selectedCase.trigger_candle_time || selectedCase.trigger_time || null,
      price: parsePrice(selectedCase.entry_price),
    },
    {
      id: "entry",
      label: "ENT",
      color: "#2563eb",
      time: selectedCase.entry_time ?? null,
      price: parsePrice(selectedCase.entry_price),
    },
    {
      id: "close",
      label: "CLS",
      color: getCaseAccentColor(selectedCase),
      time: selectedCase.close_time ?? null,
      price: parsePrice(selectedCase.close_price),
    },
  ];

  if (selectedCaseStrategyKey === "ff_fd") {
    markerDefs.unshift(
      {
        id: "fffd-outside",
        label: ffFdSide === "sell" ? "FF↑" : "FF↓",
        color: "#f59e0b",
        time: ffFdOutsideTime,
        price: ffFdOutsidePrice,
      },
      {
        id: "fffd-inside",
        label: ffFdSide === "sell" ? "FD↓" : "FD↑",
        color: "#0ea5e9",
        time: ffFdConfirmationTime,
        price: ffFdConfirmationPrice,
      },
    );
  }

  const lineDefs: Array<{
    id: string;
    label: string;
    color: string;
    value: number | null;
    dashed?: boolean;
  }> = [
    {
      id: "entry-line",
      label: "ENTRY",
      color: "#2563eb",
      value: parsePrice(selectedCase.entry_price),
    },
    {
      id: "target-line",
      label: "TARGET",
      color: "#16a34a",
      value: parsePrice(selectedCase.target_price),
      dashed: true,
    },
    {
      id: "invalid-line",
      label: "INVALID",
      color: "#dc2626",
      value: parsePrice(selectedCase.invalidation_price),
      dashed: true,
    },
    {
      id: "close-line",
      label: "CLOSE",
      color: getCaseAccentColor(selectedCase),
      value: parsePrice(selectedCase.close_price),
      dashed: true,
    },
  ];

  const overlays = createEmptyChartOverlays();

  for (const item of markerDefs) {
    const left = projector.xFromTime(item.time);
    const top = projector.yFromPrice(item.price);

    if (!isFiniteCoordinate(left) || !isFiniteCoordinate(top) || item.price === null) {
      continue;
    }

    overlays.markers.push({
      id: item.id,
      label: item.label,
      color: item.color,
      left,
      top,
      price: item.price,
      timeLabel: formatDateTime(item.time),
    });
  }

  for (const item of lineDefs) {
    const top = projector.yFromPrice(item.value);

    if (!isFiniteCoordinate(top) || item.value === null) {
      continue;
    }

    overlays.lines.push({
      id: item.id,
      label: item.label,
      color: item.color,
      top,
      value: item.value,
      dashed: item.dashed,
      showBadge: true,
    });
  }

  return overlays;
}

type PullbackPlan = {
  side: "buy" | "sell";
  triggerIndex: number;
  zoneTop: number;
  zoneBottom: number;
  swingStartIndex: number;
  swingEndIndex: number;
  impulseStartPrice: number;
  impulseEndPrice: number;
  entry: number;
  target: number;
  invalidation: number;
};

// Plano do pullback só com dados das velas (sem escala visual).
function derivePullbackPlan(candleMeta: CandleMeta[]): PullbackPlan | null {
  if (candleMeta.length < 16) {
    return null;
  }

  const closes = candleMeta.map((item) => item.close);
  const currentPrice = closes[closes.length - 1] ?? null;
  const ema9 = calculateEMA(closes, 9);
  const ema21 = calculateEMA(closes, 21);

  if (currentPrice === null || ema9 === null || ema21 === null) {
    return null;
  }

  const side: "buy" | "sell" = ema9 >= ema21 ? "buy" : "sell";
  const zoneTop = Math.max(ema9, ema21);
  const zoneBottom = Math.min(ema9, ema21);

  const lastIndex = candleMeta.length - 1;
  const searchStart = Math.max(0, lastIndex - 22);

  let triggerIndex: number | null = null;

  for (let index = lastIndex; index >= searchStart; index -= 1) {
    const candle = candleMeta[index];
    const touchedZone = candle.high >= zoneBottom && candle.low <= zoneTop;

    if (!touchedZone) continue;

    const rejection =
      side === "buy"
        ? candle.close >= zoneTop || candle.close > candle.open
        : candle.close <= zoneBottom || candle.close < candle.open;

    if (rejection) {
      triggerIndex = index;
      break;
    }
  }

  if (triggerIndex === null) {
    return null;
  }

  let swingStartIndex = Math.max(0, triggerIndex - 10);
  let swingEndIndex = Math.max(0, triggerIndex - 2);

  if (side === "buy") {
    const baseStart = Math.max(0, triggerIndex - 24);
    let localLowIndex = baseStart;
    let minLow = candleMeta[baseStart].low;

    for (let i = baseStart; i <= Math.max(baseStart, triggerIndex - 4); i += 1) {
      if (candleMeta[i].low < minLow) {
        minLow = candleMeta[i].low;
        localLowIndex = i;
      }
    }

    let localHighIndex = localLowIndex;
    let maxHigh = candleMeta[localLowIndex].high;

    for (
      let i = localLowIndex;
      i <= Math.max(localLowIndex, triggerIndex - 2);
      i += 1
    ) {
      if (candleMeta[i].high > maxHigh) {
        maxHigh = candleMeta[i].high;
        localHighIndex = i;
      }
    }

    swingStartIndex = localLowIndex;
    swingEndIndex = localHighIndex;
  } else {
    const baseStart = Math.max(0, triggerIndex - 24);
    let localHighIndex = baseStart;
    let maxHigh = candleMeta[baseStart].high;

    for (let i = baseStart; i <= Math.max(baseStart, triggerIndex - 4); i += 1) {
      if (candleMeta[i].high > maxHigh) {
        maxHigh = candleMeta[i].high;
        localHighIndex = i;
      }
    }

    let localLowIndex = localHighIndex;
    let minLow = candleMeta[localHighIndex].low;

    for (
      let i = localHighIndex;
      i <= Math.max(localHighIndex, triggerIndex - 2);
      i += 1
    ) {
      if (candleMeta[i].low < minLow) {
        minLow = candleMeta[i].low;
        localLowIndex = i;
      }
    }

    swingStartIndex = localHighIndex;
    swingEndIndex = localLowIndex;
  }


  const impulseStartPrice =
    side === "buy"
      ? candleMeta[swingStartIndex].low
      : candleMeta[swingStartIndex].high;

  const impulseEndPrice =
    side === "buy"
      ? candleMeta[swingEndIndex].high
      : candleMeta[swingEndIndex].low;

  const recentWindow = candleMeta.slice(
    Math.max(0, triggerIndex - 6),
    lastIndex + 1,
  );

  const recentHigh =
    recentWindow.length > 0
      ? Math.max(...recentWindow.map((item) => item.high))
      : currentPrice;

  const recentLow =
    recentWindow.length > 0
      ? Math.min(...recentWindow.map((item) => item.low))
      : currentPrice;

  // Faixa dos próprios candles (não a escala visível), para o plano não mudar com zoom.
  const dataRange = Math.max(
    Math.max(...candleMeta.map((item) => item.high)) -
      Math.min(...candleMeta.map((item) => item.low)),
    0.00001,
  );
  const padding = Math.max(dataRange * 0.12, 0.00001);
  const entry = side === "buy" ? zoneTop : zoneBottom;
  const target =
    side === "buy"
      ? Math.max(recentHigh, entry + padding)
      : Math.min(recentLow, entry - padding);

  const invalidation =
    side === "buy" ? zoneBottom - padding * 0.55 : zoneTop + padding * 0.55;

  return {
    side,
    triggerIndex,
    zoneTop,
    zoneBottom,
    swingStartIndex,
    swingEndIndex,
    impulseStartPrice,
    impulseEndPrice,
    entry,
    target,
    invalidation,
  };
}

function buildPullbackContextualOverlays(params: {
  candleMeta: CandleMeta[];
  score: number;
  projector: OverlayProjector;
  chartWidth: number;
  chartHeight: number;
}): ChartOverlaySet {
  const { candleMeta, score, projector, chartWidth, chartHeight } = params;

  const overlays = createEmptyChartOverlays();

  const plan = derivePullbackPlan(candleMeta);
  if (plan === null) {
    return overlays;
  }

  const {
    triggerIndex,
    zoneTop,
    zoneBottom,
    swingStartIndex,
    swingEndIndex,
    impulseStartPrice,
    impulseEndPrice,
    entry,
    target,
    invalidation,
  } = plan;
  const side = plan.side;
  const lastIndex = candleMeta.length - 1;
  const triggerCandle = candleMeta[triggerIndex];
  const compactMode = score < 85;

  const xFromIndex = (index: number) =>
    projector.xFromTime(candleMeta[index]?.openTime ?? null);

  const zoneLeftIndex = Math.max(0, triggerIndex - 2);
  const zoneRightIndex = Math.min(lastIndex, triggerIndex + 2);
  const riskLeftIndex = triggerIndex;
  const riskRightIndex = Math.min(lastIndex, triggerIndex + 3);

  const zoneLeft = xFromIndex(zoneLeftIndex);
  const zoneRight = xFromIndex(zoneRightIndex);
  const riskLeft = xFromIndex(riskLeftIndex);
  const riskRight = xFromIndex(riskRightIndex);

  const zoneTopPx = projector.yFromPrice(zoneTop);
  const zoneBottomPx = projector.yFromPrice(zoneBottom);
  const entryPx = projector.yFromPrice(entry);
  const targetPx = projector.yFromPrice(target);
  const invalidPx = projector.yFromPrice(invalidation);

  if (
    !isFiniteCoordinate(zoneLeft) ||
    !isFiniteCoordinate(zoneRight) ||
    !isFiniteCoordinate(riskLeft) ||
    !isFiniteCoordinate(riskRight) ||
    !isFiniteCoordinate(zoneTopPx) ||
    !isFiniteCoordinate(zoneBottomPx) ||
    !isFiniteCoordinate(entryPx) ||
    !isFiniteCoordinate(targetPx) ||
    !isFiniteCoordinate(invalidPx)
  ) {
    return overlays;
  }

  overlays.boxes.push({
    id: "ctx-pullback-zone",
    left: Math.min(zoneLeft, zoneRight),
    top: Math.min(zoneTopPx, zoneBottomPx),
    width: Math.max(Math.abs(zoneRight - zoneLeft), 12),
    height: Math.max(Math.abs(zoneBottomPx - zoneTopPx), 10),
    fill: "rgba(59, 130, 246, 0.12)",
    borderColor: "rgba(37, 99, 235, 0.82)",
    borderWidth: 1,
    label: "M9 / M21",
    labelColor: "#0f172a",
    labelBackground: "rgba(255,255,255,0.9)",
  });

  const impulseX1 = xFromIndex(swingStartIndex);
  const impulseX2 = xFromIndex(swingEndIndex);
  const impulseY1 = projector.yFromPrice(impulseStartPrice);
  const impulseY2 = projector.yFromPrice(impulseEndPrice);

  if (
    isFiniteCoordinate(impulseX1) &&
    isFiniteCoordinate(impulseX2) &&
    isFiniteCoordinate(impulseY1) &&
    isFiniteCoordinate(impulseY2)
  ) {
    overlays.segments.push({
      id: "ctx-pullback-impulse",
      x1: impulseX1,
      y1: impulseY1,
      x2: impulseX2,
      y2: impulseY2,
      color: "rgba(15, 23, 42, 0.8)",
      width: 2,
    });
  }

  const anchorX = xFromIndex(triggerIndex);
  const triggerCircleY = projector.yFromPrice(
    side === "buy" ? triggerCandle.low : triggerCandle.high,
  );
  const anchorY = isFiniteCoordinate(triggerCircleY)
    ? triggerCircleY
    : Math.min(zoneTopPx, zoneBottomPx);

  if (!isFiniteCoordinate(anchorX) || !isFiniteCoordinate(anchorY)) {
    return overlays;
  }

  const pullbackTag = getTopTagPlacement({
    anchorX,
    chartWidth,
    tagWidth: compactMode ? 228 : 190,
  });

  overlays.segments.push({
    id: "ctx-pullback-tag-link",
    x1: pullbackTag.connectorX,
    y1: pullbackTag.connectorY,
    x2: anchorX,
    y2: anchorY,
    color:
      side === "buy" ? "rgba(22, 163, 74, 0.9)" : "rgba(180, 83, 9, 0.9)",
    width: 2,
    dashed: true,
  });

  overlays.texts.push({
    id: "ctx-pullback-text",
    left: pullbackTag.left,
    top: pullbackTag.top,
    text: compactMode
      ? `Pullback ${side === "buy" ? "BUY" : "SELL"} · preparação`
      : `Pullback ${side === "buy" ? "BUY" : "SELL"} · ${score}%`,
    color: "#ffffff",
    background:
      side === "buy"
        ? "rgba(22, 163, 74, 0.92)"
        : "rgba(180, 83, 9, 0.92)",
    borderColor:
      side === "buy"
        ? "rgba(134, 239, 172, 0.92)"
        : "rgba(253, 186, 116, 0.92)",
  });

  if (!compactMode) {
    if (isFiniteCoordinate(triggerCircleY)) {
      overlays.circles.push({
        id: "ctx-pullback-trigger-circle",
        left: anchorX,
        top: triggerCircleY,
        radius: 18,
        color: "transparent",
        borderColor: "#2563eb",
        borderWidth: 3,
        dashed: true,
      });
    }

    overlays.boxes.push(
      {
        id: "ctx-pullback-reward",
        left: Math.min(riskLeft, riskRight),
        top: Math.min(entryPx, targetPx),
        width: Math.max(Math.abs(riskRight - riskLeft), 12),
        height: Math.max(Math.abs(targetPx - entryPx), 10),
        fill: "rgba(34, 197, 94, 0.18)",
        borderColor: "rgba(22, 163, 74, 0.88)",
        borderWidth: 1,
      },
      {
        id: "ctx-pullback-risk",
        left: Math.min(riskLeft, riskRight),
        top: Math.min(entryPx, invalidPx),
        width: Math.max(Math.abs(riskRight - riskLeft), 12),
        height: Math.max(Math.abs(invalidPx - entryPx), 10),
        fill: "rgba(239, 68, 68, 0.18)",
        borderColor: "rgba(220, 38, 38, 0.88)",
        borderWidth: 1,
      },
    );

    overlays.texts.push(
      {
        id: "ctx-pullback-entry-text",
        left: clampWithinChart(anchorX - 18, 10, chartWidth - 150),
        top: clampWithinChart(zoneBottomPx + 10, 12, chartHeight - 42),
        text: `Entry ${formatMaybeNumber(entry)}`,
        color: "#1e3a8a",
        background: "rgba(219, 234, 254, 0.96)",
        borderColor: "rgba(37, 99, 235, 0.92)",
      },
      {
        id: "ctx-pullback-target-text",
        left: clampWithinChart(riskRight + 6, 10, chartWidth - 150),
        top: clampWithinChart(targetPx - 12, 12, chartHeight - 42),
        text: `Target ${formatMaybeNumber(target)}`,
        color: "#14532d",
        background: "rgba(220, 252, 231, 0.96)",
        borderColor: "rgba(22, 163, 74, 0.92)",
      },
      {
        id: "ctx-pullback-invalid-text",
        left: clampWithinChart(riskRight + 6, 10, chartWidth - 165),
        top: clampWithinChart(invalidPx - 12, 12, chartHeight - 42),
        text: `Invalid ${formatMaybeNumber(invalidation)}`,
        color: "#7f1d1d",
        background: "rgba(254, 226, 226, 0.96)",
        borderColor: "rgba(220, 38, 38, 0.92)",
      },
    );
  }

  return overlays;
}

function buildMovingAverageCrossoverOverlays(params: {
  candleMeta: CandleMeta[];
  score: number;
  projector: OverlayProjector;
  chartWidth: number;
  chartHeight: number;
}): ChartOverlaySet {
  const { candleMeta, score, projector, chartWidth, chartHeight } = params;

  const overlays = createEmptyChartOverlays();

  if (candleMeta.length < 24) {
    return overlays;
  }

  const xFromIndex = (index: number) =>
    projector.xFromTime(candleMeta[index]?.openTime ?? null);

  const closes = candleMeta.map((item) => item.close);
  const ema9Series = closes.map((_, index) =>
    calculateEMA(closes.slice(0, index + 1), 9),
  );
  const ema21Series = closes.map((_, index) =>
    calculateEMA(closes.slice(0, index + 1), 21),
  );

  let crossIndex: number | null = null;

  for (
    let index = candleMeta.length - 1;
    index >= Math.max(1, candleMeta.length - 18);
    index -= 1
  ) {
    const prevFast = ema9Series[index - 1];
    const prevSlow = ema21Series[index - 1];
    const currFast = ema9Series[index];
    const currSlow = ema21Series[index];

    if (
      prevFast === null ||
      prevSlow === null ||
      currFast === null ||
      currSlow === null
    ) {
      continue;
    }

    const prevDiff = prevFast - prevSlow;
    const currDiff = currFast - currSlow;

    if ((prevDiff <= 0 && currDiff > 0) || (prevDiff >= 0 && currDiff < 0)) {
      crossIndex = index;
      break;
    }
  }

  if (crossIndex === null) {
    return overlays;
  }

  const fast = ema9Series[crossIndex];
  const slow = ema21Series[crossIndex];

  if (fast === null || slow === null) {
    return overlays;
  }

  const side: "buy" | "sell" = fast >= slow ? "buy" : "sell";
  const crossPrice = (fast + slow) / 2;
  const fastText = formatMaybeNumber(fast, 4);
  const slowText = formatMaybeNumber(slow, 4);

  const crossX = xFromIndex(crossIndex);
  const crossY = projector.yFromPrice(crossPrice);
  const fastY = projector.yFromPrice(fast);
  const slowY = projector.yFromPrice(slow);

  if (
    !isFiniteCoordinate(crossX) ||
    !isFiniteCoordinate(crossY) ||
    !isFiniteCoordinate(fastY) ||
    !isFiniteCoordinate(slowY)
  ) {
    return overlays;
  }

  overlays.circles.push({
    id: "ctx-cross-circle",
    left: crossX,
    top: crossY,
    radius: 18,
    color: "transparent",
    borderColor: side === "buy" ? "#16a34a" : "#dc2626",
    borderWidth: 3,
    dashed: true,
  });

  overlays.boxes.push({
    id: "ctx-cross-zone",
    left: clampWithinChart(crossX - 26, 10, chartWidth - 70),
    top: clampWithinChart(
      Math.min(fastY, slowY) - 10,
      10,
      chartHeight - 34,
    ),
    width: 52,
    height: Math.max(20, Math.abs(fastY - slowY) + 20),
    fill:
      side === "buy"
        ? "rgba(34, 197, 94, 0.12)"
        : "rgba(239, 68, 68, 0.12)",
    borderColor:
      side === "buy"
        ? "rgba(22, 163, 74, 0.88)"
        : "rgba(220, 38, 38, 0.88)",
    borderWidth: 1,
    label: "EMA 9 x EMA 21",
    labelColor: "#0f172a",
    labelBackground: "rgba(255,255,255,0.9)",
  });

  const crossTag = getTopTagPlacement({
    anchorX: crossX,
    chartWidth,
    tagWidth: 360,
  });

  overlays.segments.push({
    id: "ctx-cross-tag-link",
    x1: crossTag.connectorX,
    y1: crossTag.connectorY,
    x2: crossX,
    y2: crossY,
    color:
      side === "buy" ? "rgba(22, 163, 74, 0.9)" : "rgba(220, 38, 38, 0.9)",
    width: 2,
    dashed: true,
  });

  overlays.texts.push({
    id: "ctx-cross-text",
    left: crossTag.left,
    top: crossTag.top,
    text: `Cruzamento ${side === "buy" ? "BUY" : "SELL"} | EMA 9 ${fastText} | EMA 21 ${slowText} | ${score}%`,
    color: "#ffffff",
    background:
      side === "buy"
        ? "rgba(22, 163, 74, 0.92)"
        : "rgba(185, 28, 28, 0.92)",
    borderColor:
      side === "buy"
        ? "rgba(134, 239, 172, 0.92)"
        : "rgba(252, 165, 165, 0.92)",
  });

  return overlays;
}

function buildRangeBreakoutOverlays(params: {
  candleMeta: CandleMeta[];
  score: number;
  projector: OverlayProjector;
  chartWidth: number;
}): ChartOverlaySet {
  const { candleMeta, score, projector, chartWidth } = params;

  const overlays = createEmptyChartOverlays();

  if (candleMeta.length < 18) {
    return overlays;
  }

  const xFromIndex = (index: number) =>
    projector.xFromTime(candleMeta[index]?.openTime ?? null);

  const recent = candleMeta.slice(-14);
  const rangeHigh = Math.max(...recent.map((item) => item.high));
  const rangeLow = Math.min(...recent.map((item) => item.low));
  const leftIndex = candleMeta.length - recent.length;
  const rightIndex = candleMeta.length - 1;

  const leftX = xFromIndex(leftIndex);
  const rightX = xFromIndex(rightIndex);
  const topY = projector.yFromPrice(rangeHigh);
  const bottomY = projector.yFromPrice(rangeLow);

  if (
    !isFiniteCoordinate(leftX) ||
    !isFiniteCoordinate(rightX) ||
    !isFiniteCoordinate(topY) ||
    !isFiniteCoordinate(bottomY)
  ) {
    return overlays;
  }

  overlays.boxes.push({
    id: "ctx-range-box",
    left: Math.min(leftX, rightX),
    top: Math.min(topY, bottomY),
    width: Math.max(24, Math.abs(rightX - leftX)),
    height: Math.max(20, Math.abs(bottomY - topY)),
    fill: "rgba(245, 158, 11, 0.10)",
    borderColor: "rgba(217, 119, 6, 0.84)",
    borderWidth: 1,
    label: "Range",
    labelColor: "#78350f",
    labelBackground: "rgba(255,255,255,0.92)",
  });

  const breakoutCloseY = projector.yFromPrice(candleMeta[rightIndex]?.close ?? null);
  const breakoutAnchorY = isFiniteCoordinate(breakoutCloseY)
    ? breakoutCloseY
    : (topY + bottomY) / 2;
  const rangeTag = getTopTagPlacement({
    anchorX: rightX,
    chartWidth,
    tagWidth: 170,
  });

  overlays.segments.push({
    id: "ctx-range-tag-link",
    x1: rangeTag.connectorX,
    y1: rangeTag.connectorY,
    x2: rightX,
    y2: breakoutAnchorY,
    color: "rgba(217, 119, 6, 0.9)",
    width: 2,
    dashed: true,
  });

  overlays.texts.push({
    id: "ctx-range-text",
    left: rangeTag.left,
    top: rangeTag.top,
    text: `Range breakout · ${score}%`,
    color: "#ffffff",
    background: "rgba(217, 119, 6, 0.92)",
    borderColor: "rgba(253, 186, 116, 0.92)",
  });

  return overlays;
}

function useChartDerivedData({
  candles,
  coverageMeta,
  runDetails,
  selectedCaseId,
  chartSize,
  chartProjector,
  effectiveChartSymbol,
  effectiveChartTimeframe,
  lastCandleTick,
  marketStrategyCards,
}: UseChartDerivedDataParams): UseChartDerivedDataResult {
  const candleMeta = useMemo(() => {
    return candles
      .map((item) => ({
        openTime: item.open_time,
        closeTime: item.close_time,
        open: Number(item.open),
        high: Number(item.high),
        low: Number(item.low),
        close: Number(item.close),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.open) &&
          Number.isFinite(item.high) &&
          Number.isFinite(item.low) &&
          Number.isFinite(item.close),
      );
  }, [candles]);

  const selectedCase = useMemo<ExtendedRunCaseItem | null>(() => {
    if (!runDetails || !selectedCaseId) return null;

    const found =
      runDetails.cases.find((item) => item.id === selectedCaseId) ?? null;

    return found as ExtendedRunCaseItem | null;
  }, [runDetails, selectedCaseId]);

  const feedDiagnostics = useMemo<FeedDiagnostics>(() => {
    const firstCandle = candles[0] ?? null;
    const lastCandle = candles[candles.length - 1] ?? null;
    const runtimeTimezone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "-";

    const minLow =
      candleMeta.length > 0 ? Math.min(...candleMeta.map((item) => item.low)) : null;
    const maxHigh =
      candleMeta.length > 0 ? Math.max(...candleMeta.map((item) => item.high)) : null;

    return {
      symbol: effectiveChartSymbol || "-",
      timeframe: effectiveChartTimeframe || "-",
      totalCandles: candles.length,
      firstCandleUtc: formatUtcDateTime(firstCandle?.open_time ?? null),
      lastCandleUtc: formatUtcDateTime(lastCandle?.open_time ?? null),
      firstCandleLocal: formatDateTime(firstCandle?.open_time ?? null),
      lastCandleLocal: formatDateTime(lastCandle?.open_time ?? null),
      lastClose: lastCandle ? formatMaybeNumber(Number(lastCandle.close), 5) : "-",
      priceRange:
        minLow !== null && maxHigh !== null
          ? `${minLow.toFixed(5)} → ${maxHigh.toFixed(5)}`
          : "-",
      candleSource: lastCandle?.source ?? "-",
      candleProvider: lastCandle?.provider ?? "-",
      candleSession: lastCandle?.market_session ?? "-",
      candleTimezone: lastCandle?.timezone ?? "-",
      candleIsDelayed: formatBooleanLike(lastCandle?.is_delayed),
      candleIsMock: formatBooleanLike(lastCandle?.is_mock),
      lastTickUtc: formatUtcDateTime(lastCandleTick?.open_time ?? null),
      lastTickLocal: formatDateTime(lastCandleTick?.open_time ?? null),
      tickSource: lastCandleTick?.source ?? "-",
      tickProvider: lastCandleTick?.provider ?? "-",
      tickSession: lastCandleTick?.market_session ?? "-",
      tickTimezone: lastCandleTick?.timezone ?? "-",
      tickIsDelayed: formatBooleanLike(lastCandleTick?.is_delayed),
      tickIsMock: formatBooleanLike(lastCandleTick?.is_mock),
      runtimeTimezone,
      coverageMode: coverageMeta?.mode ?? "-",
      coverageCount: coverageMeta?.count ?? 0,
      coverageStartUtc: formatUtcDateTime(coverageMeta?.start_at ?? null),
      coverageEndUtc: formatUtcDateTime(coverageMeta?.end_at ?? null),
      coverageFirstOpenUtc: formatUtcDateTime(coverageMeta?.first_open_time ?? null),
      coverageLastCloseUtc: formatUtcDateTime(coverageMeta?.last_close_time ?? null),
      coverageFirstOpenLocal: formatDateTime(coverageMeta?.first_open_time ?? null),
      coverageLastCloseLocal: formatDateTime(coverageMeta?.last_close_time ?? null),
    };
  }, [
    candles,
    candleMeta,
    coverageMeta,
    effectiveChartSymbol,
    effectiveChartTimeframe,
    lastCandleTick,
  ]);

  const overlays = useMemo(() => {
    if (
      candleMeta.length === 0 ||
      chartSize.width <= 0 ||
      chartSize.height <= 0
    ) {
      return createEmptyChartOverlays();
    }

    const projector: OverlayProjector = {
      xFromTime: chartProjector.xFromTime,
      yFromPrice: chartProjector.yFromPrice,
    };

    const bestContextualStrategy = getBestContextualStrategy(marketStrategyCards);

    if (bestContextualStrategy?.id === "strategy-pullback") {
      return buildPullbackContextualOverlays({
        candleMeta,
        score: bestContextualStrategy.score,
        projector,
        chartWidth: chartSize.width,
        chartHeight: chartSize.height,
      });
    }

    if (bestContextualStrategy?.id === "strategy-moving-average-crossover") {
      return buildMovingAverageCrossoverOverlays({
        candleMeta,
        score: bestContextualStrategy.score,
        projector,
        chartWidth: chartSize.width,
        chartHeight: chartSize.height,
      });
    }

    if (bestContextualStrategy?.id === "strategy-range-breakout") {
      return buildRangeBreakoutOverlays({
        candleMeta,
        score: bestContextualStrategy.score,
        projector,
        chartWidth: chartSize.width,
      });
    }

    if (selectedCase) {
      return buildSelectedCaseOverlays({
        selectedCase,
        candleMeta,
        runStrategyKey: runDetails?.run?.strategy_key ?? "",
        projector,
      });
    }

    return createEmptyChartOverlays();
  }, [
    selectedCase,
    candleMeta,
    chartProjector,
    chartSize.width,
    chartSize.height,
    runDetails?.run?.strategy_key,
    marketStrategyCards,
  ]);

  const legendCloseColor = useMemo(() => {
    return getCaseAccentColor(selectedCase);
  }, [selectedCase]);

  const pullbackSignal = useMemo<PullbackSignal | null>(() => {
    const best = getBestContextualStrategy(marketStrategyCards) as
      | ContextualStrategyCard
      | null;

    if (best?.id !== "strategy-pullback" || best.score < SIMULATION_SCORE_THRESHOLD) {
      return null;
    }

    const plan = derivePullbackPlan(candleMeta);
    if (plan === null) return null;

    // Não dispara com a vela em formação: o gatilho precisa estar fechado.
    const lastIndex = candleMeta.length - 1;
    const lastIsForming =
      lastCandleTick !== null &&
      lastCandleTick !== undefined &&
      lastCandleTick.open_time === candleMeta[lastIndex]?.openTime;
    const lastClosedIndex = lastIsForming ? lastIndex - 1 : lastIndex;
    if (plan.triggerIndex > lastClosedIndex) return null;

    const trigger = candleMeta[plan.triggerIndex];

    return {
      key: `${effectiveChartSymbol}|${effectiveChartTimeframe}|pullback|${plan.side}|${trigger.openTime}`,
      symbol: effectiveChartSymbol,
      timeframe: effectiveChartTimeframe,
      strategyKey: "strategy-pullback",
      side: plan.side,
      score: Math.round(best.score),
      triggerOpenTime: trigger.openTime,
      entry: plan.entry,
      stop: plan.invalidation,
      target: plan.target,
      context: {
        summary: best.summary ?? "",
        status: best.status ?? "",
        factors: best.factors ?? [],
      },
    };
  }, [
    marketStrategyCards,
    candleMeta,
    lastCandleTick,
    effectiveChartSymbol,
    effectiveChartTimeframe,
  ]);

  return {
    feedDiagnostics,
    overlays,
    legendCloseColor,
    pullbackSignal,
  };
}

export default useChartDerivedData;
