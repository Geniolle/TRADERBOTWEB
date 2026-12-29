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
