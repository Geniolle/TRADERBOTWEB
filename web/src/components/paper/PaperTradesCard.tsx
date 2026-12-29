import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { API_HTTP_BASE_URL } from "../../constants/config";

type PaperTrade = {
  id: number;
  symbol: string;
  timeframe: string;
  trigger_time: number;
  side: "buy" | "sell";
  entry: number;
  stop: number;
  target: number;
  status: string;
  gross_r: number | null;
  net_r: number | null;
  fill_time: number | null;
  exit_time: number | null;
  exit_price: number | null;
  strategy?: string;
  score?: number;
};

type PaperResponse = {
  started_at: number;
  strategy: string;
  reward_risk: number;
  pairs: { symbol: string; timeframe: string }[];
  trades: PaperTrade[];
  cumulative: { time: number; r: number }[];
  strategy_trades?: PaperTrade[];
  strategy_cumulative?: { time: number; r: number }[];
};

type Props = {
  cardStyle: CSSProperties;
  symbol: string;
  timeframe: string;
  livePrice: number | null;
};

const REFRESH_MS = 60_000;

const STATUS_LABEL: Record<string, string> = {
  armed: "Aguardando entrada",
  open: "Aberta",
  gain: "No alvo",
  loss: "No stop",
  timeout: "Tempo esgotado",
  not_filled: "Não executada",
};

const STRATEGY_LABEL: Record<string, string> = {
  crossover: "Cruzamento de Médias",
  pullback: "Pullback",
  range_breakout: "Rompimento de Range",
  fade: "Fade",
  mean_reversion: "Reversão à Média",
};

const CLOSED = new Set(["gain", "loss", "timeout"]);

function formatUtc(seconds: number | null): string {
  if (seconds === null) return "-";
  return new Date(seconds * 1000).toISOString().slice(5, 16).replace("T", " ");
}

// Preço com casas certas: forex (abaixo de 100) com 5 casas, cripto com 2.
function formatPrice(value: number): string {
  const digits = Math.abs(value) >= 100 ? 2 : 5;
  return value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatR(value: number, digits = 2): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}R`;
}

// R bruto em aberto, sem taxas. Só existe quando o preço ao vivo é do mesmo par e tempo.
function floatingR(trade: PaperTrade, price: number | null): number | null {
  if (price === null || trade.status !== "open") return null;
  const risk = Math.abs(trade.entry - trade.stop);
  if (!risk) return null;
  const move = trade.side === "buy" ? price - trade.entry : trade.entry - price;
  return move / risk;
}

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const width = 600;
  const height = 80;
  const low = Math.min(0, ...points);
  const high = Math.max(0, ...points);
  const span = high - low || 1;
  const x = (i: number) => (i / (points.length - 1)) * width;
  const y = (value: number) => height - ((value - low) / span) * height;
  const line = points.map((value, i) => `${x(i).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label="Resultado acumulado em R">
      <line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeDasharray="4 4" />
      <polyline points={line} fill="none" stroke="#0f172a" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function PaperTradesCard({ cardStyle, symbol, timeframe, livePrice }: Props) {
  const [data, setData] = useState<PaperResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`${API_HTTP_BASE_URL}/paper/trades`, { signal: controller.signal });
        if (!response.ok) throw new Error(`O servidor respondeu com erro ${response.status}.`);
        setData((await response.json()) as PaperResponse);
        setError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Falha ao carregar as operações simuladas.");
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  const summary = useMemo(() => {
    if (!data) return null;
    const closed = data.trades.filter((t) => CLOSED.has(t.status) && t.net_r !== null);
    const total = closed.reduce((sum, t) => sum + (t.net_r ?? 0), 0);
    const wins = closed.filter((t) => (t.net_r ?? 0) > 0).length;
    return { count: data.trades.length, closed: closed.length, total, wins };
  }, [data]);

  const strategySummary = useMemo(() => {
    if (!data) return null;
    const items = data.strategy_trades ?? [];
    const closed = items.filter((t) => CLOSED.has(t.status) && t.net_r !== null);
    const total = closed.reduce((sum, t) => sum + (t.net_r ?? 0), 0);
    return { count: items.length, closed: closed.length, total };
  }, [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const candidate = data.trades.map((t) => ({ ...t, origin: "Candidato" }));
    const strategies = (data.strategy_trades ?? []).map((t) => ({
      ...t,
      origin: `${STRATEGY_LABEL[t.strategy ?? ""] ?? t.strategy} ${t.score ?? ""}%`,
    }));
    return [...candidate, ...strategies].sort((a, b) => b.trigger_time - a.trigger_time);
  }, [data]);

  const pairsLabel = data?.pairs.map((p) => `${p.symbol} ${p.timeframe}`).join(" · ") ?? "";

  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: "#0f172a" }}>Operações simuladas em tempo real</h2>
          <p style={{ margin: "6px 0 0 0", fontSize: 13, color: "#475569" }}>
            Sem ordem real. Candidato: Bollinger a favor, RR {data?.reward_risk ?? 2.5}, dias úteis + nuvem + EMA 200.
            {pairsLabel ? ` Pares: ${pairsLabel}.` : ""}
            {data ? ` Desde ${formatUtc(data.started_at)} UTC.` : ""}
          </p>
        </div>
        {summary ? (
          <div style={{ fontSize: 13, color: "#334155", textAlign: "right" }}>
            <div>Fechadas: {summary.closed} de {summary.count}</div>
            <div>Acertos: {summary.wins} de {summary.closed}</div>
            <div style={{ fontWeight: 700, color: summary.total >= 0 ? "#15803d" : "#b91c1c" }}>
              Candidato acumulado: {formatR(summary.total)}
            </div>
            {strategySummary ? (
              <div style={{ marginTop: 4 }}>
                Teste 70%: fechadas {strategySummary.closed} de {strategySummary.count} · {formatR(strategySummary.total)}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? <p style={{ color: "#b91c1c", fontSize: 13 }}>{error}</p> : null}

      {data && data.cumulative.length > 1 ? (
        <div style={{ marginTop: 12 }}>
          <Sparkline points={data.cumulative.map((c) => c.r)} />
        </div>
      ) : null}

      {data && rows.length === 0 ? (
        <p style={{ marginTop: 12, fontSize: 14, color: "#475569" }}>Nenhum gatilho desde o início do teste.</p>
      ) : null}

      {data && rows.length > 0 ? (
        <div style={{ marginTop: 12, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#64748b" }}>
                <th style={{ padding: "6px 8px" }}>Gatilho (UTC)</th>
                <th style={{ padding: "6px 8px" }}>Origem</th>
                <th style={{ padding: "6px 8px" }}>Par</th>
                <th style={{ padding: "6px 8px" }}>Lado</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Entrada</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Stop</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Alvo</th>
                <th style={{ padding: "6px 8px" }}>Situação</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Bruto</th>
                <th style={{ padding: "6px 8px", textAlign: "right" }}>Líquido</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((trade) => {
                const isLive = trade.symbol === symbol && trade.timeframe === timeframe;
                const open = floatingR(trade, isLive ? livePrice : null);
                const closed = trade.net_r !== null && CLOSED.has(trade.status);
                const gross = closed
                  ? formatR(trade.gross_r ?? 0)
                  : open !== null
                    ? `${formatR(open)} (aberto)`
                    : "-";
                const net = closed ? formatR(trade.net_r ?? 0) : "-";
                return (
                  <tr key={trade.id} style={{ borderTop: "1px solid #eef2f7" }}>
                    <td style={{ padding: "6px 8px" }}>{formatUtc(trade.trigger_time)}</td>
                    <td style={{ padding: "6px 8px" }}>{trade.origin}</td>
                    <td style={{ padding: "6px 8px" }}>
                      {trade.symbol} {trade.timeframe}
                    </td>
                    <td style={{ padding: "6px 8px" }}>{trade.side === "buy" ? "Compra" : "Venda"}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right" }}>{formatPrice(trade.entry)}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right" }}>{formatPrice(trade.stop)}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right" }}>{formatPrice(trade.target)}</td>
                    <td style={{ padding: "6px 8px" }}>{STATUS_LABEL[trade.status] ?? trade.status}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right" }}>{gross}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right", fontWeight: 600 }}>{net}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
