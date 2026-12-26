import type {
  LiveStrategyStateItem,
  LiveStrategyStatesPayload,
} from "../../hooks/useRealtimeFeed";

type ChartLiveStrategyStatesProps = {
  states: LiveStrategyStatesPayload;
};

const STRATEGY_LABELS: Record<string, string> = {
  bollinger_reversal: "Bollinger Reversal",
  ff_fd: "FF/FD",
};

function describeState(item: LiveStrategyStateItem): {
  text: string;
  color: string;
} {
  const side = item.direction === "long" ? "COMPRA" : "VENDA";
  const sideColor = item.direction === "long" ? "#16a34a" : "#dc2626";

  if (item.state === "armed") {
    return {
      text: `indo para ${side}: fechou fora da banda, aguardando voltar`,
      color: "#d97706",
    };
  }

  if (item.state === "confirmed") {
    const suffix = item.provisional ? " (provisória, vela ainda aberta)" : "";
    return { text: `${side} confirmada${suffix}`, color: sideColor };
  }

  return { text: "sem setup", color: "#64748b" };
}

function ChartLiveStrategyStates({ states }: ChartLiveStrategyStatesProps) {
  return (
    <div
      aria-label="Estado ao vivo das estratégias"
      style={{
        display: "flex",
        gap: 8,
        flexWrap: "wrap",
        marginTop: 10,
        fontSize: 12,
      }}
    >
      {states.states.map((item) => {
        const { text, color } = describeState(item);
        return (
          <span
            key={item.strategy_key}
            style={{
              border: `1px solid ${color}`,
              color,
              borderRadius: 999,
              padding: "3px 10px",
            }}
          >
            <strong>{STRATEGY_LABELS[item.strategy_key] ?? item.strategy_key}:</strong>{" "}
            {text}
          </span>
        );
      })}
    </div>
  );
}

export default ChartLiveStrategyStates;
