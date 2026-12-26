import { useEffect, useRef } from "react";
import {
  ColorType,
  LineSeries,
  createChart,
  type UTCTimestamp,
} from "lightweight-charts";

import type { LabReport, LabSummary as Summary } from "../../services/labApi";
import {
  formatLabDate,
  formatNumber,
  formatPercent,
  formatR,
} from "../../utils/labFormat";
import { labVerdict } from "./labVerdict";
import { card, hint, left, table, td, th, title } from "./labStyles";

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 13, color: "#475569" }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: "#0f172a", margin: "2px 0" }}>
        {value}
      </div>
      <div style={{ fontSize: 12, lineHeight: 1.45, color: "#475569" }}>{note}</div>
    </div>
  );
}

function Curve({ points }: { points: LabReport["curve"] }) {
  const container = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!container.current || points.length < 2) return;
    const chart = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#ffffff" },
        textColor: "#475569",
      },
      grid: { vertLines: { visible: false }, horzLines: { color: "#eef2f7" } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderColor: "#dbe2ea" },
      localization: { locale: "pt-BR" },
      handleScroll: false,
      handleScale: false,
    });
    const series = chart.addSeries(LineSeries, {
      color: "#2563eb",
      lineWidth: 2,
      priceLineVisible: false,
      priceFormat: {
        type: "custom",
        minMove: 0.01,
        formatter: (value: number) => formatR(value, 1),
      },
    });
    series.setData(
      points.map((point) => ({
        time: point.time as UTCTimestamp,
        value: point.total_r,
      })),
    );
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points]);

  if (points.length < 2) return null;
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 600, color: "#0f172a", marginBottom: 6 }}>
        Resultado acumulado, já com taxas
      </div>
      <div ref={container} style={{ height: 220 }} />
    </div>
  );
}

function PeriodRow({ label, summary }: { label: string; summary: Summary }) {
  return (
    <tr>
      <td style={{ ...td, ...left }}>{label}</td>
      <td style={td}>{formatNumber(summary.closed)}</td>
      <td style={td}>{formatPercent(summary.hit_rate)}</td>
      <td style={td}>{formatR(summary.average_gross_r)}</td>
      <td style={td}>{formatR(summary.average_net_r)}</td>
      <td style={td}>{formatR(summary.total_net_r, 1)}</td>
    </tr>
  );
}

export default function LabSummary({ report }: { report: LabReport }) {
  const { total, train, test } = report;
  const verdict = labVerdict(report);
  const tones = {
    good: { color: "#14532d", background: "#f0fdf4", border: "#86efac" },
    bad: { color: "#7f1d1d", background: "#fef2f2", border: "#fecaca" },
    unsure: { color: "#78350f", background: "#fffbeb", border: "#fcd34d" },
  }[verdict.tone];

  return (
    <section style={card}>
      <h2 style={title}>Resumo</h2>
      <p style={hint}>
        {formatNumber(report.candles)} velas, de {formatLabDate(report.first_time)} a{" "}
        {formatLabDate(report.last_time)}. 1R é o valor arriscado entre a entrada e o stop.
      </p>

      <div
        style={{
          padding: "12px 14px",
          borderRadius: 10,
          border: `1px solid ${tones.border}`,
          background: tones.background,
          color: tones.color,
          fontSize: 14,
          lineHeight: 1.5,
        }}
      >
        <strong>{verdict.title}</strong> {verdict.text}
      </div>

      {total.closed > 0 && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 20,
              margin: "20px 0",
            }}
          >
            <Tile
              label="Chegou ao alvo"
              value={formatPercent(total.hit_rate)}
              note={`${formatNumber(total.gains)} no alvo, ${formatNumber(total.losses)} no stop, ${formatNumber(total.timeouts)} por tempo`}
            />
            <Tile
              label="Média sem taxas"
              value={formatR(total.average_gross_r)}
              note="Mostra se o sinal acerta a direção"
            />
            <Tile
              label="Peso das taxas"
              value={formatR(total.average_fee_r === null ? null : -total.average_fee_r)}
              note="Quanto a compra e a venda custam, por operação"
            />
            <Tile
              label="Média final"
              value={formatR(total.average_net_r)}
              note={`Total de ${formatR(total.total_net_r, 1)} no período`}
            />
            <Tile
              label="Terminou positiva"
              value={formatPercent(total.positive_rate)}
              note={`Precisa de ${formatPercent(total.breakeven_rate)} para empatar`}
            />
            <Tile
              label="Perdas seguidas"
              value={formatNumber(total.worst_losing_streak)}
              note={`${formatNumber(total.not_filled)} ordens não foram executadas`}
            />
          </div>

          <Curve points={report.curve} />

          <div style={{ overflowX: "auto", marginTop: 16 }}>
            <table style={table}>
              <thead>
                <tr>
                  <th style={{ ...th, ...left }}>Período</th>
                  <th style={th}>Executadas</th>
                  <th style={th}>No alvo</th>
                  <th style={th}>Sem taxas</th>
                  <th style={th}>Final</th>
                  <th style={th}>Total</th>
                </tr>
              </thead>
              <tbody>
                <PeriodRow
                  label={`Procura (70%), até ${formatLabDate(report.split_time)}`}
                  summary={train}
                />
                <PeriodRow label="Conferência (30% mais recentes)" summary={test} />
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
