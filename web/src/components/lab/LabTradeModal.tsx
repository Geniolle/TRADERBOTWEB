import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  LineSeries,
  createChart,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";

import useLabQuery from "../../hooks/useLabQuery";
import {
  labPath,
  type LabFeatures,
  type LabTradeChart,
} from "../../services/labApi";
import {
  STATUS_LABEL,
  formatLabDateTime,
  formatLabTime,
  formatNumber,
  formatR,
} from "../../utils/labFormat";
import { createLabTradeLayer } from "../chart/labTradeLayer";
import { formatChartPrice } from "../chart/utils/chartFormatters";
import LabEvolution from "./LabEvolution";
import { MIN_STOP_PERCENT, shouldAvoid, stopPercent } from "./entryWarning";
import { button, hint, left, table, td, th, title } from "./labStyles";

const EMAS = [
  { key: "ema9", label: "EMA 9", color: "#d97706" },
  { key: "ema21", label: "EMA 21", color: "#7c3aed" },
  { key: "ema200", label: "EMA 200", color: "#64748b" },
] as const;

const READINGS: Array<{ key: string; label: string; digits: number; suffix?: string }> = [
  { key: "rsi", label: "RSI", digits: 1 },
  { key: "adx", label: "ADX (força da tendência)", digits: 1 },
  { key: "ema200_favor", label: "Distância da EMA 200, a favor", digits: 2, suffix: " ATR" },
  { key: "cloud_favor", label: "Distância da nuvem, a favor", digits: 2, suffix: " ATR" },
  { key: "vwap_favor", label: "Distância da VWAP, a favor", digits: 2, suffix: " ATR" },
  { key: "macd_favor", label: "MACD, a favor", digits: 2 },
  { key: "volume_ratio", label: "Volume contra a média", digits: 2, suffix: "x" },
  { key: "volatility", label: "Volatilidade contra a média", digits: 2, suffix: "x" },
];

function Chart({ data, details }: { data: LabTradeChart; details: boolean }) {
  const container = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const chart = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#ffffff" },
        textColor: "#475569",
      },
      grid: { vertLines: { visible: false }, horzLines: { color: "#eef2f7" } },
      rightPriceScale: { borderColor: "#dbe2ea" },
      timeScale: {
        borderColor: "#dbe2ea",
        timeVisible: true,
        tickMarkFormatter: (time: Time) => formatLabTime(Number(time)),
      },
      localization: {
        locale: "pt-BR",
        priceFormatter: formatChartPrice,
        timeFormatter: (time: Time) => formatLabDateTime(Number(time)),
      },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: "#16a34a",
      downColor: "#dc2626",
      wickUpColor: "#16a34a",
      wickDownColor: "#dc2626",
      borderVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    candles.setData(
      data.candles.map((item) => ({
        time: item.time as UTCTimestamp,
        open: item.open,
        high: item.high,
        low: item.low,
        close: item.close,
      })),
    );
    for (const ema of EMAS) {
      const series = chart.addSeries(LineSeries, {
        color: ema.color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        // A EMA 200 pode estar longe: não deixa ela achatar as velas.
        autoscaleInfoProvider: ema.key === "ema200" ? () => null : undefined,
      });
      series.setData(
        data.candles.flatMap((item) => {
          const value = item[ema.key];
          return value === null ? [] : [{ time: item.time as UTCTimestamp, value }];
        }),
      );
    }
    createLabTradeLayer(chart, candles).update({
      trades: [data.trade],
      focusId: data.trade.id,
      showDetails: details,
      times: data.candles.map((item) => item.time),
    });
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data, details]);

  return <div ref={container} style={{ height: 400 }} />;
}

function reading(features: LabFeatures | null, item: (typeof READINGS)[number]): string {
  const value = features?.[item.key];
  if (value === null || value === undefined) return "-";
  return `${formatNumber(value, item.digits)}${item.suffix ?? ""}`;
}

export default function LabTradeModal({
  id,
  query,
  onClose,
}: {
  id: number;
  query: Record<string, string | number>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [details, setDetails] = useState(false);
  const { data, error } = useLabQuery<LabTradeChart>(labPath(`/trades/${id}`, query));

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const trade = data?.trade;
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      aria-label="Operação no gráfico"
      style={{
        width: "min(1100px, 94vw)",
        maxHeight: "92vh",
        padding: 0,
        border: "1px solid #dbe2ea",
        borderRadius: 16,
        color: "#0f172a",
      }}
    >
      <div style={{ padding: 20 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <h2 style={{ ...title, flex: 1 }}>
            {trade
              ? `${trade.side === "buy" ? "Compra" : "Venda"}, ${STATUS_LABEL[trade.status].toLowerCase()} ${trade.net_r === null ? "" : formatR(trade.net_r)}`
              : "Carregando operação"}
          </h2>
          {trade?.zone && (
            <button
              type="button"
              aria-pressed={details}
              style={button(details)}
              onClick={() => setDetails(!details)}
            >
              Detalhes
            </button>
          )}
          <button type="button" style={button()} onClick={() => dialog.current?.close()}>
            Fechar
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {data && trade && (
          <>
            <p style={hint}>
              {trade.reading.path} Gatilho em {formatLabDateTime(trade.trigger_time)}.
              {trade.fill_time !== null &&
                trade.fill_price !== null &&
                ` Executada em ${formatLabDateTime(trade.fill_time)} a ${formatChartPrice(trade.fill_price)}.`}
              {trade.net_r !== null &&
                ` Sem taxas: ${formatR(trade.gross_r)}. Taxas: ${formatR(-(trade.fee_r ?? 0))}.`}
              {trade.ambiguous &&
                " Alvo e stop caíram na mesma vela, então contou como stop."}
            </p>
            {shouldAvoid(String(query.strategy), trade) && (
              <p
                style={{
                  margin: "0 0 14px",
                  padding: "10px 12px",
                  borderRadius: 8,
                  background: "#fee2e2",
                  color: "#7f1d1d",
                  fontSize: 13,
                }}
              >
                <strong>Não entrar.</strong> O stop está a {formatNumber(stopPercent(trade), 2)}%
                da entrada. Abaixo de {formatNumber(MIN_STOP_PERCENT, 1)}%, as taxas pesam demais
                no pullback.
              </p>
            )}
            <Chart data={data} details={details} />
            <div
              style={{
                display: "flex",
                gap: 16,
                flexWrap: "wrap",
                fontSize: 12,
                color: "#475569",
                marginTop: 8,
              }}
            >
              {EMAS.map((ema) => (
                <span key={ema.key}>
                  <span
                    aria-hidden
                    style={{
                      display: "inline-block",
                      width: 16,
                      height: 2,
                      background: ema.color,
                      verticalAlign: "middle",
                      marginRight: 6,
                    }}
                  />
                  {ema.label}
                </span>
              ))}
              {details && <span>Tracejado azul: zona das médias. Pontilhado: impulso.</span>}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                gap: 24,
                marginTop: 16,
              }}
            >
              <table style={table}>
                <thead>
                  <tr>
                    <th style={{ ...th, ...left }}>Indicador</th>
                    <th style={th}>No gatilho</th>
                    <th style={th}>Na saída</th>
                  </tr>
                </thead>
                <tbody>
                  {READINGS.map((item) => (
                    <tr key={item.key}>
                      <td style={{ ...td, ...left }}>{item.label}</td>
                      <td style={td}>{reading(trade.features, item)}</td>
                      <td style={td}>{reading(data.exit_features, item)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                <strong>Contra a operação no gatilho</strong>
                <ul style={{ margin: "4px 0 12px", paddingLeft: 18 }}>
                  {trade.reading.against.length === 0 && <li>Nada</li>}
                  {trade.reading.against.map((item) => (
                    <li key={item}>Faltou: {item}</li>
                  ))}
                </ul>
                <strong>A favor</strong>
                <ul style={{ margin: "4px 0 12px", paddingLeft: 18 }}>
                  {trade.reading.in_favor.length === 0 && <li>Nada</li>}
                  {trade.reading.in_favor.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <span style={{ color: "#475569" }}>
                  Uma operação só não prova a causa. Use o quadro de indicadores para isso.
                </span>
              </div>
            </div>
            <LabEvolution trade={trade} steps={data.evolution} />
          </>
        )}
      </div>
    </dialog>
  );
}
