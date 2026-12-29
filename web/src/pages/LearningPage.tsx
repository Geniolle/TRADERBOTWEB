import { useEffect, useMemo, useState } from "react";
import AppShell from "../components/layout/AppShell";
import useCandles from "../hooks/useCandles";
import useCandlestickChart from "../hooks/useCandlestickChart";
import { CHART_HEIGHT } from "../constants/chart";
import { API_HTTP_BASE_URL } from "../constants/config";
import type { LabStatus, LabTrade } from "../services/labApi";

const SYMBOL = "BTC/USDT";
const TIMEFRAME = "1h";
const PROVIDER = "binance";
const REFRESH_MS = 30_000;

/** Estratégias do teste 70%. Só o pullback liga agora; as outras ficam para depois. */
const STRATEGIES: { id: string; name: string; enabled: boolean }[] = [
  { id: "pullback", name: "Pullback", enabled: true },
  { id: "crossover", name: "Cruzamento de médias", enabled: false },
  { id: "range_breakout", name: "Rompimento de range", enabled: false },
  { id: "fade", name: "Fade", enabled: false },
  { id: "mean_reversion", name: "Reversão à média", enabled: false },
];

type PaperTrade = {
  id: number;
  symbol: string;
  timeframe: string;
  strategy: string;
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
};

/** Adapta a operação do teste 70% ao formato que a camada de operações do gráfico desenha. */
function toChartTrade(t: PaperTrade): LabTrade {
  return {
    id: t.id,
    side: t.side,
    status: t.status as LabStatus,
    trigger_time: t.trigger_time,
    armed_at: t.trigger_time,
    entry: t.entry,
    stop: t.stop,
    target: t.target,
    fill_time: t.fill_time ?? t.trigger_time,
    fill_price: t.entry,
    exit_time: t.exit_time,
    exit_price: t.exit_price,
    bars: null,
    gross_r: t.gross_r,
    fee_r: null,
    net_r: t.net_r,
    mfe_r: 0,
    mae_r: 0,
    ambiguous: false,
    zone: null,
    impulse: null,
    features: {},
    reading: { path: "", against: [], in_favor: [] },
  };
}

function useStrategyTrades(): PaperTrade[] {
  const [trades, setTrades] = useState<PaperTrade[]>([]);

  useEffect(() => {
    let controller = new AbortController();
    const load = async () => {
      controller.abort();
      controller = new AbortController();
      try {
        const response = await fetch(`${API_HTTP_BASE_URL}/paper/trades`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const body = (await response.json()) as { strategy_trades?: PaperTrade[] };
        setTrades(body.strategy_trades ?? []);
      } catch {
        // Falha de rede: mantém a última leitura. Próxima tentativa em REFRESH_MS.
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, []);

  return trades;
}

function StrategyMenu({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
      Estratégia
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {STRATEGIES.map((s) => (
          <option key={s.id} value={s.id} disabled={!s.enabled}>
            {s.enabled ? s.name : `${s.name} (em breve)`}
          </option>
        ))}
      </select>
    </label>
  );
}

type LearningBar = {
  bar_index: number;
  bar_time: number;
  close: number;
  r_close: number;
  mfe_r: number;
  mae_r: number;
  rsi14: number | null;
  adx14: number | null;
  macd_hist: number | null;
  vol_ratio: number | null;
  ema9_above_ema21: number | null;
  close_above_ema200: number | null;
};

type LearningBarsGroup = { trigger_time: number; bars: LearningBar[] };

function useLearningBars(symbol: string, timeframe: string): LearningBarsGroup[] {
  const [groups, setGroups] = useState<LearningBarsGroup[]>([]);

  useEffect(() => {
    let controller = new AbortController();
    const load = async () => {
      controller.abort();
      controller = new AbortController();
      try {
        const query = new URLSearchParams({ symbol, timeframe });
        const response = await fetch(`${API_HTTP_BASE_URL}/paper/learning/bars?${query}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        setGroups((await response.json()) as LearningBarsGroup[]);
      } catch {
        // Mantém a última leitura.
      }
    };
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [symbol, timeframe]);

  return groups;
}

const fixed = (value: number | null, digits = 1) =>
  value === null ? "-" : value.toFixed(digits);
const yesNo = (value: number | null) =>
  value === null ? "-" : value === 1 ? "sim" : "não";
const macdLabel = (value: number | null) =>
  value === null ? "-" : value < 0 ? `vendedor (${value.toFixed(2)})` : `comprador (+${value.toFixed(2)})`;

/** Indicadores vela a vela da operação em foco, abaixo do gráfico. */
function LearningBarsPanel({ bars }: { bars: LearningBar[] }) {
  if (bars.length === 0) {
    return <p>Nenhuma vela registrada para esta operação.</p>;
  }
  const cell: React.CSSProperties = { padding: "4px 8px", textAlign: "right", whiteSpace: "nowrap" };
  const head: React.CSSProperties = { ...cell, fontWeight: 600, borderBottom: "1px solid #cbd5e1" };
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead>
          <tr>
            <th style={{ ...head, textAlign: "left" }}>Vela</th>
            <th style={head}>Fechamento</th>
            <th style={head}>R aberto</th>
            <th style={head}>MFE (máx. a favor)</th>
            <th style={head}>MAE (máx. contra)</th>
            <th style={head}>RSI 14</th>
            <th style={head}>ADX 14</th>
            <th style={head}>MACD</th>
            <th style={head}>Volume relativo</th>
            <th style={head}>EMA 9 acima da 21</th>
            <th style={head}>Fecha acima da EMA 200</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.bar_time}>
              <td style={{ ...cell, textAlign: "left" }}>
                {b.bar_index === 0 ? "Gatilho" : `+${b.bar_index}`} ·{" "}
                {new Date(b.bar_time * 1000).toISOString().slice(5, 16).replace("T", " ")}
              </td>
              <td style={cell}>{fixed(b.close, 2)}</td>
              <td style={cell}>{fixed(b.r_close, 2)}</td>
              <td style={cell}>{fixed(b.mfe_r, 2)}</td>
              <td style={cell}>{fixed(b.mae_r, 2)}</td>
              <td style={cell}>{fixed(b.rsi14)}</td>
              <td style={cell}>{fixed(b.adx14)}</td>
              <td style={cell}>{macdLabel(b.macd_hist)}</td>
              <td style={cell}>{fixed(b.vol_ratio, 2)}</td>
              <td style={cell}>{yesNo(b.ema9_above_ema21)}</td>
              <td style={cell}>{yesNo(b.close_above_ema200)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Gráfico de aprendizado: desenha gatilho, entrada, stop, alvo e saída da estratégia escolhida. */
function LearningChart() {
  const [strategy, setStrategy] = useState("pullback");
  const trades = useStrategyTrades();

  const { candles, loadingCandles, candlesError } = useCandles({
    effectiveChartSymbol: SYMBOL,
    effectiveChartTimeframe: TIMEFRAME,
    selectedProvider: PROVIDER,
  });

  const labLayer = useMemo(() => {
    const items = trades
      .filter((t) => t.symbol === SYMBOL && t.timeframe === TIMEFRAME && t.strategy === strategy)
      .map(toChartTrade);
    return {
      trades: items,
      focusId: items.length ? items[items.length - 1].id : null,
      showDetails: false,
    };
  }, [trades, strategy]);

  const { chartContainerRef } = useCandlestickChart({
    candles,
    seriesKey: `${SYMBOL}|${TIMEFRAME}`,
    labLayer,
    pickedTradeId: null,
    trackView: false,
  });

  const count = labLayer.trades.length;
  const focusTrigger =
    labLayer.trades.find((t) => t.id === labLayer.focusId)?.trigger_time ?? null;
  const barGroups = useLearningBars(SYMBOL, TIMEFRAME);
  const focusBars =
    barGroups.find((g) => g.trigger_time === focusTrigger)?.bars ?? [];

  return (
    <div style={{ padding: 16, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <strong>{SYMBOL}</strong>
        <span>{TIMEFRAME}</span>
        <StrategyMenu value={strategy} onChange={setStrategy} />
        <span>{count} operação(ões) simulada(s)</span>
        {loadingCandles ? <span>Carregando velas…</span> : null}
        {candlesError ? <span role="alert">{candlesError}</span> : null}
      </div>
      <div
        ref={chartContainerRef}
        style={{ width: "100%", height: CHART_HEIGHT, minWidth: 0 }}
      />
      <LearningBarsPanel bars={focusBars} />
    </div>
  );
}

export default function LearningPage() {
  return (
    <AppShell
      sectionLabel="Aprendizado"
      activePath="/aprendizado"
      sidebarWidth={220}
      mainPadding={0}
    >
      <LearningChart />
    </AppShell>
  );
}
