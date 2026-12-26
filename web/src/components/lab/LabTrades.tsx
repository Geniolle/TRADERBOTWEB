import { useState } from "react";

import useLabQuery from "../../hooks/useLabQuery";
import { labPath, type LabStatus, type LabTradeList } from "../../services/labApi";
import {
  STATUS_LABEL,
  formatLabDateTime,
  formatNumber,
  formatR,
  statusColor,
} from "../../utils/labFormat";
import { formatChartPrice } from "../chart/utils/chartFormatters";
import { button, card, hint, left, table, td, th, title } from "./labStyles";

const PAGE = 15;
const FILTERS: Array<{ value: LabStatus | ""; label: string }> = [
  { value: "", label: "Todas" },
  { value: "gain", label: "No alvo" },
  { value: "loss", label: "No stop" },
  { value: "timeout", label: "Tempo esgotado" },
  { value: "not_filled", label: "Não executadas" },
];

export default function LabTrades({
  query,
  onOpen,
}: {
  query: Record<string, string | number>;
  onOpen: (id: number) => void;
}) {
  const [status, setStatus] = useState<LabStatus | "">("");
  const [page, setPage] = useState(0);
  const { data, error, loading } = useLabQuery<LabTradeList>(
    labPath("/trades", { ...query, status, offset: page * PAGE, limit: PAGE }),
  );
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));

  return (
    <section style={card}>
      <h2 style={title}>Operações</h2>
      <p style={hint}>
        Da mais recente para a mais antiga. Abra uma para ver o momento no gráfico e como
        estavam os indicadores.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={status === item.value}
            style={button(status === item.value)}
            onClick={() => {
              setStatus(item.value);
              setPage(0);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div style={{ overflowX: "auto", opacity: loading ? 0.5 : 1 }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={{ ...th, ...left }}>Gatilho</th>
              <th style={{ ...th, ...left }}>Lado</th>
              <th style={{ ...th, ...left }}>Resultado</th>
              <th style={th}>Entrada</th>
              <th style={th}>Final</th>
              <th style={{ ...th, ...left }}>O que aconteceu</th>
              <th style={th} aria-label="Abrir" />
            </tr>
          </thead>
          <tbody>
            {(data?.items ?? []).map((trade) => (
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
                <td style={td}>{formatChartPrice(trade.entry)}</td>
                <td style={td}>{formatR(trade.net_r)}</td>
                <td style={{ ...td, ...left, minWidth: 260 }}>{trade.reading.path}</td>
                <td style={td}>
                  <button
                    type="button"
                    style={{ ...button(), height: 30 }}
                    onClick={() => onOpen(trade.id)}
                  >
                    Ver gráfico
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.total === 0 && <p style={hint}>Nenhuma operação com este filtro.</p>}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginTop: 12,
          fontSize: 13,
          color: "#475569",
        }}
      >
        <button
          type="button"
          style={button()}
          disabled={page === 0}
          onClick={() => setPage(page - 1)}
        >
          Mais recentes
        </button>
        <span>
          Página {page + 1} de {formatNumber(pages)} ({formatNumber(data?.total ?? 0)}{" "}
          operações)
        </span>
        <button
          type="button"
          style={button()}
          disabled={page + 1 >= pages}
          onClick={() => setPage(page + 1)}
        >
          Mais antigas
        </button>
      </div>
    </section>
  );
}
