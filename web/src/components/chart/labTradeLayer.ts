import {
  LineSeries,
  LineStyle,
  createSeriesMarkers,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  type ISeriesApi,
  type ISeriesPrimitive,
  type LineData,
  type SeriesAttachedParameter,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";

import type { LabTrade } from "../../services/labApi";
import { LAB_COLORS, formatAxisTick, formatR } from "../../utils/labFormat";

export type LabLayerInput = {
  trades: LabTrade[];
  /** Operação desenhada por completo. As outras viram só um ponto. */
  focusId: number | null;
  showDetails: boolean;
  /** Horários das velas do gráfico. Um horário fora da lista abriria um buraco no eixo. */
  times: number[];
};

type Segment = { from: number; to: number; start: number; end: number };

const at = (seconds: number) => seconds as UTCTimestamp;

/** Forma na vela (sem texto). O texto fica no rótulo com linha guia. */
export function buildTradeMarkers(
  trade: LabTrade,
  known: Set<number>,
): SeriesMarker<Time>[] {
  const buy = trade.side === "buy";
  const markers: SeriesMarker<Time>[] = [];
  if (known.has(trade.trigger_time)) {
    markers.push({
      time: at(trade.trigger_time),
      position: buy ? "aboveBar" : "belowBar",
      shape: "circle",
      color: LAB_COLORS.waiting,
      size: 0.6,
    });
  }
  if (trade.fill_time !== null && known.has(trade.fill_time)) {
    markers.push({
      time: at(trade.fill_time),
      position: buy ? "belowBar" : "aboveBar",
      shape: buy ? "arrowUp" : "arrowDown",
      color: LAB_COLORS.entry,
      size: 1.4,
    });
  }
  if (
    trade.fill_time !== null &&
    trade.exit_time !== null &&
    known.has(trade.exit_time)
  ) {
    markers.push({
      time: at(trade.exit_time),
      position: buy ? "aboveBar" : "belowBar",
      shape: "square",
      color: (trade.net_r ?? 0) > 0 ? LAB_COLORS.gain : LAB_COLORS.loss,
      size: 1,
    });
  }
  return markers.sort((a, b) => Number(a.time) - Number(b.time));
}

export type Callout = {
  time: number;
  price: number;
  above: boolean;
  text: string;
  color: string;
};

/** Textos dos marcadores, cada um ancorado no preço da vela. */
export function buildTradeCallouts(
  trade: LabTrade,
  known: Set<number>,
  candle: (time: number) => { high: number; low: number } | undefined,
): Callout[] {
  const buy = trade.side === "buy";
  const out: Callout[] = [];
  if (known.has(trade.trigger_time)) {
    const bar = candle(trade.trigger_time);
    out.push({
      time: trade.trigger_time,
      price: bar ? (buy ? bar.high : bar.low) : trade.entry,
      above: buy,
      color: LAB_COLORS.waiting,
      text:
        trade.status === "not_filled"
          ? "Gatilho, não executou"
          : trade.status === "armed"
            ? "Armada"
            : "Gatilho",
    });
  }
  if (trade.fill_time !== null && known.has(trade.fill_time)) {
    // Só no gráfico de 1d a execução vem um dia ou mais depois do gatilho.
    const daily = trade.fill_time - trade.trigger_time >= 86400;
    out.push({
      time: trade.fill_time,
      price: trade.fill_price ?? trade.entry,
      above: !buy,
      color: LAB_COLORS.entry,
      text: `${buy ? "Comprou" : "Vendeu"} ${formatAxisTick(trade.fill_time, daily ? 2 : 3)}`,
    });
  }
  if (
    trade.fill_time !== null &&
    trade.exit_time !== null &&
    known.has(trade.exit_time)
  ) {
    const bar = candle(trade.exit_time);
    out.push({
      time: trade.exit_time,
      price:
        trade.exit_price ?? (bar ? (buy ? bar.high : bar.low) : trade.target),
      above: buy,
      color: (trade.net_r ?? 0) > 0 ? LAB_COLORS.gain : LAB_COLORS.loss,
      text: `Saiu ${formatR(trade.net_r)}`,
    });
  }
  return out;
}

/** Desenha rótulos afastados da vela, com linha fina e seta até o preço. */
class CalloutOverlay implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<"Candlestick"> | null = null;
  private refresh: (() => void) | null = null;
  private items: Callout[] = [];
  private readonly view: IPrimitivePaneView = {
    zOrder: () => "top",
    renderer: () => this.renderer,
  };
  private readonly renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      target.useMediaCoordinateSpace(({ context }) => this.drawAll(context));
    },
  };

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart as IChartApi;
    this.series = series as ISeriesApi<"Candlestick">;
    this.refresh = requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.refresh = null;
  }

  setItems(items: Callout[]) {
    this.items = items;
    this.refresh?.();
  }

  updateAllViews() {}

  paneViews() {
    return [this.view];
  }

  private drawAll(ctx: CanvasRenderingContext2D) {
    if (!this.chart || !this.series || this.items.length === 0) return;
    const timeScale = this.chart.timeScale();
    const placed: { x: number; w: number; slot: number; above: boolean }[] = [];
    const LABEL_H = 18;
    const STEP = 22;
    const BASE = 34;

    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";

    const points = this.items
      .map((item) => {
        const x = timeScale.timeToCoordinate(at(item.time));
        const y = this.series!.priceToCoordinate(item.price);
        return x === null || y === null
          ? null
          : { item, x: Number(x), y: Number(y) };
      })
      .filter((p): p is { item: Callout; x: number; y: number } => p !== null)
      .sort((a, b) => a.x - b.x);

    for (const { item, x, y } of points) {
      const w = ctx.measureText(item.text).width + 12;
      // Primeiro nível livre do mesmo lado, sem sobrepor rótulo já colocado.
      let slot = 0;
      while (
        placed.some(
          (p) =>
            p.above === item.above &&
            p.slot === slot &&
            Math.abs(p.x - x) < (p.w + w) / 2 + 4,
        )
      ) {
        slot += 1;
      }
      placed.push({ x, w, slot, above: item.above });

      const dir = item.above ? -1 : 1;
      const cy = y + dir * (BASE + slot * STEP);
      const edge = cy - dir * (LABEL_H / 2);

      ctx.strokeStyle = item.color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, edge);
      ctx.lineTo(x, y + dir * 4);
      ctx.stroke();

      // Seta até a vela.
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 4, y + dir * 7);
      ctx.lineTo(x + 4, y + dir * 7);
      ctx.closePath();
      ctx.fill();

      const left = x - w / 2;
      const top = cy - LABEL_H / 2;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = item.color;
      ctx.beginPath();
      ctx.roundRect(left, top, w, LABEL_H, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, x, cy);
    }
  }
}

function toLineData(
  segment: Segment | null,
  known: Set<number>,
): LineData<Time>[] {
  if (!segment || !known.has(segment.from) || !known.has(segment.to)) return [];
  if (segment.to <= segment.from)
    return [{ time: at(segment.from), value: segment.start }];
  return [
    { time: at(segment.from), value: segment.start },
    { time: at(segment.to), value: segment.end },
  ];
}

/** Desenha operações com as séries do próprio gráfico: seguem o zoom e o arrasto. */
export function createLabTradeLayer(
  chart: IChartApi,
  candleSeries: ISeriesApi<"Candlestick">,
) {
  const markers = createSeriesMarkers(candleSeries, []);
  const callouts = new CalloutOverlay();
  candleSeries.attachPrimitive(callouts);

  const line = (color: string, title: string, style: LineStyle, width: 1 | 2) =>
    chart.addSeries(LineSeries, {
      color,
      title,
      lineWidth: width,
      lineStyle: style,
      priceLineVisible: false,
      lastValueVisible: title !== "",
      crosshairMarkerVisible: false,
    });

  const entry = line(LAB_COLORS.entry, "Entrada", LineStyle.Solid, 2);
  const stop = line(LAB_COLORS.loss, "Stop", LineStyle.Solid, 2);
  const target = line(LAB_COLORS.gain, "Alvo", LineStyle.Solid, 2);
  const zoneTop = line("#93c5fd", "", LineStyle.Dashed, 1);
  const zoneBottom = line("#93c5fd", "", LineStyle.Dashed, 1);
  const impulse = line("#0f172a", "", LineStyle.Dotted, 2);

  return {
    update({ trades, focusId, showDetails, times }: LabLayerInput) {
      const known = new Set(times);
      const lastTime = times[times.length - 1] ?? 0;
      const focus =
        trades.find(
          (item) => item.id === focusId && known.has(item.trigger_time),
        ) ?? null;

      const level = (price: number): Segment | null =>
        focus && {
          from: focus.trigger_time,
          to: focus.exit_time ?? lastTime,
          start: price,
          end: price,
        };

      entry.setData(toLineData(level(focus?.entry ?? 0), known));
      stop.setData(toLineData(level(focus?.stop ?? 0), known));
      target.setData(toLineData(level(focus?.target ?? 0), known));

      const zone = showDetails ? (focus?.zone ?? null) : null;
      zoneTop.setData(zone ? toLineData(level(zone[0]), known) : []);
      zoneBottom.setData(zone ? toLineData(level(zone[1]), known) : []);
      const move = showDetails ? (focus?.impulse ?? null) : null;
      impulse.setData(
        toLineData(
          move && {
            from: move.start_time,
            to: move.end_time,
            start: move.start_price,
            end: move.end_price,
          },
          known,
        ),
      );

      const points = trades
        .filter(
          (item) =>
            item.id !== focus?.id &&
            item.net_r !== null &&
            item.exit_time !== null &&
            known.has(item.exit_time),
        )
        .map<SeriesMarker<Time>>((item) => ({
          time: at(item.exit_time as number),
          position: "aboveBar",
          shape: "circle",
          size: 0.5,
          color: (item.net_r ?? 0) > 0 ? LAB_COLORS.gain : LAB_COLORS.loss,
        }));

      markers.setMarkers(
        [...points, ...(focus ? buildTradeMarkers(focus, known) : [])].sort(
          (a, b) => Number(a.time) - Number(b.time),
        ),
      );

      const bars = new Map<number, { high: number; low: number }>();
      for (const bar of candleSeries.data() as {
        time: Time;
        high: number;
        low: number;
      }[]) {
        bars.set(Number(bar.time), { high: bar.high, low: bar.low });
      }
      callouts.setItems(
        focus ? buildTradeCallouts(focus, known, (time) => bars.get(time)) : [],
      );
    },
  };
}

export type LabTradeLayer = ReturnType<typeof createLabTradeLayer>;
