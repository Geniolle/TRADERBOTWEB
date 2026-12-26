// web/src/components/simulation/SimulationSessionsCard.tsx

import type { SimulationSession } from "../../hooks/useSimulationSessions";
import { formatChartPrice } from "../chart/utils/chartFormatters";

type SimulationSessionsCardProps = {
  sessions: SimulationSession[];
};

function formatWhen(value: string | null): string {
  if (!value) return "-";
  const iso = value.endsWith("Z") ? value : `${value}Z`;
  return new Date(iso).toLocaleString("pt-BR");
}

function formatPoints(value: number): string {
  return formatChartPrice(value);
}

function formatR(value: number | null): string {
  if (value === null) return "-";
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function outcomeTone(session: SimulationSession): { color: string; label: string } {
  if (session.status === "open") return { color: "#2563eb", label: "Aberta" };
  if (session.outcome === "ALVO") return { color: "#16a34a", label: "ALVO" };
  if (session.outcome === "STOP") return { color: "#dc2626", label: "STOP" };
  return { color: "#b45309", label: "TIMEOUT" };
}

const cellStyle = {
  padding: "8px 10px",
  borderBottom: "1px solid #e2e8f0",
  fontSize: 13,
  whiteSpace: "nowrap" as const,
};

function SimulationSessionsCard({ sessions }: SimulationSessionsCardProps) {
  return (
    <section
      style={{
        margin: "16px 0",
        padding: 16,
        borderRadius: 14,
        background: "#ffffff",
        border: "1px solid #dbe2ea",
      }}
    >
      <div style={{ marginBottom: 12 }}>
        <strong style={{ fontSize: 16, color: "#0f172a" }}>
          Sessões de simulação
        </strong>
        <div style={{ fontSize: 13, color: "#64748b" }}>
          Aberta automaticamente quando uma estratégia passa de 90% em vela fechada.
          Resultado em pontos e em R, sem tamanho de posição nem taxas.
        </div>
      </div>

      {sessions.length === 0 ? (
        <div style={{ fontSize: 13, color: "#64748b" }}>Nenhuma sessão ainda.</div>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#475569" }}>
                <th style={cellStyle}>Gatilho</th>
                <th style={cellStyle}>Símbolo</th>
                <th style={cellStyle}>TF</th>
                <th style={cellStyle}>Estratégia</th>
                <th style={cellStyle}>Lado</th>
                <th style={cellStyle}>Score</th>
                <th style={cellStyle}>Entrada</th>
                <th style={cellStyle}>Stop</th>
                <th style={cellStyle}>Alvo</th>
                <th style={cellStyle}>Resultado</th>
                <th style={cellStyle}>Velas</th>
                <th style={cellStyle}>MFE</th>
                <th style={cellStyle}>MAE</th>
                <th style={cellStyle}>R</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => {
                const tone = outcomeTone(session);
                return (
                  <tr key={session.id}>
                    <td style={cellStyle}>{formatWhen(session.trigger_open_time)}</td>
                    <td style={cellStyle}>{session.symbol}</td>
                    <td style={cellStyle}>{session.timeframe}</td>
                    <td style={cellStyle}>{session.strategy_key}</td>
                    <td style={cellStyle}>{session.side === "buy" ? "Compra" : "Venda"}</td>
                    <td style={cellStyle}>{session.score}%</td>
                    <td style={cellStyle}>{formatPoints(session.entry_price)}</td>
                    <td style={cellStyle}>{formatPoints(session.stop_price)}</td>
                    <td style={cellStyle}>{formatPoints(session.target_price)}</td>
                    <td style={{ ...cellStyle, color: tone.color, fontWeight: 700 }}>
                      {tone.label}
                      {session.close_price !== null
                        ? ` @ ${formatPoints(session.close_price)}`
                        : ""}
                    </td>
                    <td style={cellStyle}>{session.bars}</td>
                    <td style={cellStyle}>{formatPoints(session.mfe)}</td>
                    <td style={cellStyle}>{formatPoints(session.mae)}</td>
                    <td style={{ ...cellStyle, fontWeight: 700 }}>
                      {formatR(session.r_multiple)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default SimulationSessionsCard;
