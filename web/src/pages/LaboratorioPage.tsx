import { useEffect, useMemo, useState } from "react";

import AppShell from "../components/layout/AppShell";
import LabBreakdown from "../components/lab/LabBreakdown";
import LabCompare from "../components/lab/LabCompare";
import LabIndicators from "../components/lab/LabIndicators";
import LabRobustness from "../components/lab/LabRobustness";
import LabSummary from "../components/lab/LabSummary";
import LabTradeModal from "../components/lab/LabTradeModal";
import LabTrades from "../components/lab/LabTrades";
import { button, card, control, hint } from "../components/lab/labStyles";
import useLabQuery from "../hooks/useLabQuery";
import {
  labPath,
  type LabOptions,
  type LabParams,
  type LabReport,
} from "../services/labApi";

const PARAM_FIELDS: Record<
  keyof LabParams,
  { label: string; min: number; max: number; step: number }
> = {
  stop_atr: { label: "Folga do stop (ATR)", min: 0, max: 5, step: 0.1 },
  reward_risk: { label: "Alvo (vezes o risco)", min: 0.2, max: 10, step: 0.1 },
  entry_bars: { label: "Velas para executar", min: 1, max: 50, step: 1 },
  timeout_bars: { label: "Velas até desistir", min: 1, max: 500, step: 1 },
  fee_percent: { label: "Taxa por lado (%)", min: 0, max: 1, step: 0.01 },
};

const field = { display: "grid", gap: 4, fontSize: 13, color: "#475569" } as const;

function Lab({ options }: { options: LabOptions }) {
  const [symbol, setSymbol] = useState(options.symbols[0]);
  const [timeframe, setTimeframe] = useState("1h");
  const [strategyKey, setStrategyKey] = useState(options.strategies[0].key);
  const [draft, setDraft] = useState<LabParams>(options.defaults);
  const [params, setParams] = useState<LabParams>(options.defaults);
  const [filters, setFilters] = useState<string[]>([]);
  const [openTrade, setOpenTrade] = useState<number | null>(null);

  // Espera a pessoa terminar de digitar e ignora valores fora do limite.
  useEffect(() => {
    const valid = (Object.keys(PARAM_FIELDS) as Array<keyof LabParams>).every((key) => {
      const { min, max, step } = PARAM_FIELDS[key];
      const value = draft[key];
      return value >= min && value <= max && (step < 1 || Number.isInteger(value));
    });
    if (!valid) return;
    const timer = window.setTimeout(() => setParams(draft), 500);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const strategy =
    options.strategies.find((item) => item.key === strategyKey) ?? options.strategies[0];
  const base = useMemo(
    () => ({ symbol, timeframe, strategy: strategyKey, ...params }),
    [symbol, timeframe, strategyKey, params],
  );
  const query = useMemo(() => ({ ...base, filters: filters.join(",") }), [base, filters]);
  const { data: report, error, loading } = useLabQuery<LabReport>(
    labPath("/report", query),
  );
  const changed = strategy.params.some((key) => draft[key] !== options.defaults[key]);

  return (
    <div style={{ display: "grid", gap: 18, padding: 16, minWidth: 0 }}>
      <LabCompare
        options={options}
        symbol={symbol}
        strategy={strategyKey}
        timeframe={timeframe}
        onPick={(nextStrategy, nextTimeframe) => {
          setStrategyKey(nextStrategy);
          setTimeframe(nextTimeframe);
        }}
      />

      <section style={card}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "end" }}>
          <label style={field}>
            Estratégia
            <select
              style={control}
              value={strategyKey}
              onChange={(event) => setStrategyKey(event.target.value)}
            >
              {options.strategies.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label style={field}>
            Ativo
            <select
              style={control}
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
            >
              {options.symbols.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label style={field}>
            Tempo gráfico
            <select
              style={control}
              value={timeframe}
              onChange={(event) => setTimeframe(event.target.value)}
            >
              {options.timeframes.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          {strategy.params.map((key) => {
            const { label, ...limits } = PARAM_FIELDS[key];
            return (
              <label key={key} style={field}>
                {label}
                <input
                  type="number"
                  {...limits}
                  style={{ ...control, width: 130 }}
                  value={Number.isNaN(draft[key]) ? "" : draft[key]}
                  onChange={(event) =>
                    setDraft({ ...draft, [key]: event.target.valueAsNumber })
                  }
                />
              </label>
            );
          })}
          {changed && (
            <button
              type="button"
              style={button()}
              onClick={() => setDraft(options.defaults)}
            >
              Voltar ao padrão
            </button>
          )}
          {filters.length > 0 && (
            <button type="button" style={button()} onClick={() => setFilters([])}>
              Tirar filtros ({filters.length})
            </button>
          )}
        </div>
        <p style={{ ...hint, margin: "12px 0 0" }}>{strategy.rule}</p>
      </section>

      {error && (
        <section role="alert" style={{ ...card, color: "#7f1d1d" }}>
          {error}
        </section>
      )}
      {!report && loading && <section style={card}>Calculando o resultado.</section>}
      {report && (
        <div
          aria-busy={loading}
          style={{ display: "grid", gap: 18, minWidth: 0, opacity: loading ? 0.5 : 1 }}
        >
          <LabSummary report={report} />
          <LabRobustness path={labPath("/robustness", query)} filterCount={filters.length} />
          <LabIndicators
            indicators={report.indicators}
            selected={filters}
            onToggle={(key) =>
              setFilters((current) =>
                current.includes(key)
                  ? current.filter((item) => item !== key)
                  : [...current, key],
              )
            }
          />
          <LabBreakdown groups={report.breakdown} />
          {/* A chave volta a lista à primeira página quando a pergunta muda. */}
          <LabTrades key={JSON.stringify(query)} query={query} onOpen={setOpenTrade} />
        </div>
      )}
      {openTrade !== null && (
        <LabTradeModal id={openTrade} query={base} onClose={() => setOpenTrade(null)} />
      )}
    </div>
  );
}

export default function LaboratorioPage() {
  const { data, error } = useLabQuery<LabOptions>(labPath("/options"));
  return (
    <AppShell
      sectionLabel="Laboratório"
      activePath="/laboratorio"
      sidebarWidth={220}
      mainPadding={0}
    >
      {data ? (
        <Lab options={data} />
      ) : (
        <div style={{ padding: 16 }} role={error ? "alert" : undefined}>
          {error || "Carregando o laboratório."}
        </div>
      )}
    </AppShell>
  );
}
