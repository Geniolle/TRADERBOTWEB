import type { LabLive, LabStrategy, LabTrade } from "../../services/labApi";
import {
  STATUS_LABEL,
  formatLabDateTime,
  formatR,
  statusColor,
} from "../../utils/labFormat";
import { formatChartPrice } from "../chart/utils/chartFormatters";
import { button, card, control, hint, left, table, td, th, title } from "./labStyles";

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

export default function LabLiveCard({
  live,
  error,
  strategies,
  strategy,
  onStrategy,
  focusId,
  onFocus,
}: {
  live: LabLive | null;
  error: string;
  strategies: LabStrategy[];
  strategy: string;
  onStrategy: (key: string) => void;
  focusId: number | null;
  onFocus: (id: number) => void;
}) {
  const trades = [...(live?.trades ?? [])].reverse();
  const latest = trades[0];

  return (
    <section style={card}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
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
          Ver 12 meses no Laboratório
        </a>
      </div>
      {error && (
        <p role="alert" style={hint}>
          {error}
        </p>
      )}
      {live && !live.available && (
        <p style={hint}>
          O laboratório acompanha BTC/USDT e ETH/USDT em 5m, 15m e 1h. Escolha um deles para
          ver as operações aqui.
        </p>
      )}
      {latest && <p style={hint}>{describe(latest)}</p>}
      {trades.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={{ ...th, ...left }}>Gatilho</th>
                <th style={{ ...th, ...left }}>Lado</th>
                <th style={{ ...th, ...left }}>Situação</th>
                <th style={{ ...th, ...left }}>Executou</th>
                <th style={th}>Entrada</th>
                <th style={th}>Stop</th>
                <th style={th}>Alvo</th>
                <th style={th}>Final</th>
                <th style={th} />
              </tr>
            </thead>
            <tbody>
              {trades.slice(0, 8).map((trade) => (
                <tr key={trade.id}>
                  <td style={{ ...td, textAlign: "left" }}>
                    {formatLabDateTime(trade.trigger_time)}
                  </td>
                  <td style={{ ...td, textAlign: "left" }}>
                    {trade.side === "buy" ? "Compra" : "Venda"}
                  </td>
                  <td style={{ ...td, textAlign: "left" }}>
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
                  </td>
                  <td style={{ ...td, textAlign: "left" }}>
                    {trade.fill_time === null ? "Não" : formatLabDateTime(trade.fill_time)}
                  </td>
                  <td style={td}>{formatChartPrice(trade.entry)}</td>
                  <td style={td}>{formatChartPrice(trade.stop)}</td>
                  <td style={td}>{formatChartPrice(trade.target)}</td>
                  <td style={td}>{formatR(trade.net_r)}</td>
                  <td style={td}>
                    <button
                      type="button"
                      aria-pressed={focusId === trade.id}
                      style={{ ...button(focusId === trade.id), height: 30 }}
                      onClick={() => onFocus(trade.id)}
                    >
                      Mostrar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
