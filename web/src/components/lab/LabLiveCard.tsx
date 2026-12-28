import { useState } from "react";

import useLabQuery from "../../hooks/useLabQuery";
import {
  labPath,
  type LabCompareRow,
  type LabLive,
  type LabStrategy,
  type LabTrade,
} from "../../services/labApi";
import {
  STATUS_LABEL,
  formatLabDateTime,
  formatNumber,
  formatPercent,
  formatR,
  statusColor,
} from "../../utils/labFormat";
import { formatChartPrice } from "../chart/utils/chartFormatters";
import { bestTimeframe, isSolid } from "./bestTimeframe";
import LabTradeModal from "./LabTradeModal";
import { avoidReasons, distancePercent, warningNote } from "./entryWarning";
import {
  badge,
  button,
  card,
  control,
  hint,
  left,
  table,
  td,
  th,
  title,
} from "./labStyles";

// São dez colunas: menos respiro que as outras tabelas para caber no cartão.
const cell = { ...td, padding: "8px 6px" };
const head = { ...th, padding: "8px 6px" };
const rowButton = { height: 30, padding: "0 7px", fontSize: 12 };

function describe(trade: LabTrade): string {
  const side = trade.side === "buy" ? "Compra" : "Venda";
  const levels = `Entrada ${formatChartPrice(trade.entry)}, stop ${formatChartPrice(trade.stop)}, alvo ${formatChartPrice(trade.target)}.`;
  if (trade.status === "armed") {
    return `${side} armada em ${formatLabDateTime(trade.armed_at)}. Ainda não executou. ${levels}`;
  }
  if (trade.status === "open" && trade.fill_time !== null) {
    return `${side} executada em ${formatLabDateTime(trade.fill_time)} e ainda aberta. ${levels}`;
  }
  if (trade.status === "not_filled") {
    return `Última ordem (${side.toLowerCase()}) não foi executada. ${trade.reading.path}`;
  }
  return `Última operação (${side.toLowerCase()}): ${STATUS_LABEL[trade.status].toLowerCase()}, ${formatR(trade.net_r)} com taxas. ${trade.reading.path}`;
}

function describeTimeframe(
  rows: LabCompareRow[],
  strategy: string,
  timeframe: string,
): string {
  const row = rows.find(
    (item) => item.strategy === strategy && item.timeframe === timeframe,
  );
  if (!row) return "";
  const now = `No histórico de ${timeframe}, ${formatPercent(row.positive_rate)} de ${formatNumber(row.closed)} operações deram lucro, com média de ${formatR(row.average_net_r)} já com taxas.`;
  const best = bestTimeframe(rows, strategy);
  if (!best) return now;
  const name =
    (best.average_net_r ?? 0) > 0
      ? "O melhor tempo desta estratégia"
      : "O tempo em que esta estratégia perde menos";
  const doubt =
    (best.average_net_r ?? 0) > 0 && !isSolid(best)
      ? " O ganho ainda pode ser acaso."
      : "";
  if (best.timeframe === timeframe) return `${now} ${name} é este.${doubt}`;
  return `${now} ${name} é ${best.timeframe}: ${formatPercent(best.positive_rate)} e ${formatR(best.average_net_r)}.${doubt}`;
}

export default function LabLiveCard({
  live,
  error,
  symbol,
  timeframe,
  strategies,
  strategy,
  onStrategy,
  focusId,
  onFocus,
}: {
  symbol: string;
  timeframe: string;
  live: LabLive | null;
  error: string;
  strategies: LabStrategy[];
  strategy: string;
  onStrategy: (key: string) => void;
  focusId: number | null;
  onFocus: (id: number) => void;
}) {
  const [openTrade, setOpenTrade] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(true);
  const { data: compare } = useLabQuery<LabCompareRow[]>(
    live?.available ? labPath("/compare", { symbol }) : null,
  );
  const timeframeNote = describeTimeframe(compare ?? [], strategy, timeframe);
  const trades = [...(live?.trades ?? [])].reverse();
  const latest = trades[0];

  return (
    <section style={card}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          alignItems: "center",
        }}
      >
        <h2 style={{ ...title, flex: 1 }}>Operações simuladas no gráfico</h2>
        <label style={{ fontSize: 13, color: "#475569" }}>
          Estratégia{" "}
          <select
            style={control}
            value={strategy}
            onChange={(event) => onStrategy(event.target.value)}
          >
            {strategies.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <a href="/laboratorio" style={{ fontSize: 13, color: "#1d4ed8" }}>
          Ver o histórico no Laboratório
        </a>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-label={
            expanded
              ? "Ocultar operações simuladas no gráfico"
              : "Expandir operações simuladas no gráfico"
          }
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 34,
            height: 34,
            borderRadius: 999,
            border: "1px solid #cbd5e1",
            background: "#ffffff",
            color: "#0f172a",
            fontSize: 16,
            fontWeight: 700,
            lineHeight: 1,
            cursor: "pointer",
          }}
        >
          {expanded ? "−" : "+"}
        </button>
      </div>
      {expanded && (
        <>
          {error && (
            <p role="alert" style={hint}>
              {error}
            </p>
          )}
          {live && !live.available && (
            <p style={hint}>
              O laboratório acompanha BTC/USDT e ETH/USDT. Escolha um deles para
              ver as operações aqui.
            </p>
          )}
          {latest && <p style={hint}>{describe(latest)}</p>}
          {timeframeNote && <p style={hint}>{timeframeNote}</p>}
          {trades.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table style={table}>
                <thead>
                  <tr>
                    <th style={{ ...head, ...left }}>Gatilho</th>
                    <th style={{ ...head, ...left }}>Lado</th>
                    <th style={{ ...head, ...left }}>Situação</th>
                    <th style={{ ...head, ...left }}>Executou</th>
                    <th style={head}>Entrada</th>
                    <th style={head}>Stop</th>
                    <th style={head}>Alvo</th>
                    <th style={head}>Final</th>
                    <th style={head} />
                  </tr>
                </thead>
                <tbody>
                  {trades.slice(0, 8).map((trade) => (
                    <tr key={trade.id}>
                      <td style={{ ...cell, textAlign: "left" }}>
                        {formatLabDateTime(trade.trigger_time)}
                      </td>
                      <td style={{ ...cell, textAlign: "left" }}>
                        {trade.side === "buy" ? "Compra" : "Venda"}
                      </td>
                      <td style={{ ...cell, textAlign: "left" }}>
                        <span
                          aria-hidden
                          style={{
                            display: "inline-block",
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            marginRight: 6,
                            background: statusColor(trade),
                          }}
                        />
                        {STATUS_LABEL[trade.status]}
                        {avoidReasons(strategy, trade).length > 0 && (
                          <div style={{ marginTop: 4 }}>
                            <span style={badge("#991b1b", "#fee2e2")}>
                              Não entrar
                            </span>
                          </div>
                        )}
                      </td>
                      <td style={{ ...cell, textAlign: "left" }}>
                        {trade.fill_time === null
                          ? "Não"
                          : formatLabDateTime(trade.fill_time)}
                      </td>
                      <td style={cell}>{formatChartPrice(trade.entry)}</td>
                      <td style={cell}>
                        {formatChartPrice(trade.stop)}
                        <div style={{ fontSize: 12, color: "#475569" }}>
                          a{" "}
                          {formatNumber(
                            distancePercent(trade.entry, trade.stop),
                            2,
                          )}
                          %
                        </div>
                      </td>
                      <td style={cell}>
                        {formatChartPrice(trade.target)}
                        <div style={{ fontSize: 12, color: "#475569" }}>
                          a{" "}
                          {formatNumber(
                            distancePercent(trade.entry, trade.target),
                            2,
                          )}
                          %
                        </div>
                      </td>
                      <td style={cell}>{formatR(trade.net_r)}</td>
                      <td style={cell}>
                        <button
                          type="button"
                          aria-pressed={focusId === trade.id}
                          style={{
                            ...button(focusId === trade.id),
                            ...rowButton,
                          }}
                          onClick={() => onFocus(trade.id)}
                        >
                          Mostrar
                        </button>{" "}
                        <button
                          type="button"
                          style={{ ...button(), ...rowButton }}
                          onClick={() => setOpenTrade(trade.id)}
                        >
                          Indicadores
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {trades
            .slice(0, 8)
            .some((trade) => avoidReasons(strategy, trade).length > 0) && (
            <p style={{ ...hint, margin: "12px 0 0" }}>
              <strong>Não entrar.</strong> {warningNote(strategy)}
            </p>
          )}
          {openTrade !== null && (
            <LabTradeModal
              id={openTrade}
              query={{ symbol, timeframe, strategy }}
              onClose={() => setOpenTrade(null)}
            />
          )}
        </>
      )}
    </section>
  );
}
