import {
  LineSeries,
  LineStyle,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type LineData,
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
    markers.push({
      time: at(trade.fill_time),
      position: buy ? "belowBar" : "aboveBar",
      shape: buy ? "arrowUp" : "arrowDown",
      color: LAB_COLORS.entry,
      size: 1.4,
      text: `${buy ? "Comprou" : "Vendeu"} ${formatAxisTick(trade.fill_time, daily ? 2 : 3)}`,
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
      text: `Saiu ${formatR(trade.net_r)}`,
    });
  }
  return markers.sort((a, b) => Number(a.time) - Number(b.time));
}

function toLineData(segment: Segment | null, known: Set<number>): LineData<Time>[] {
  if (!segment || !known.has(segment.from) || !known.has(segment.to)) return [];
  if (segment.to <= segment.from) return [{ time: at(segment.from), value: segment.start }];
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
        trades.find((item) => item.id === focusId && known.has(item.trigger_time)) ??
        null;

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
    },
  };
}

export type LabTradeLayer = ReturnType<typeof createLabTradeLayer>;
