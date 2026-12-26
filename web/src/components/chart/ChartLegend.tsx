// web/src/components/chart/ChartLegend.tsx

import { LAB_COLORS } from "../../utils/labFormat";

type ChartLegendProps = {
  showDetails: boolean;
  onToggleDetails: () => void;
};

const ITEMS = [
  { color: LAB_COLORS.entry, text: "Seta azul: ordem executada" },
  { color: LAB_COLORS.waiting, text: "Ponto laranja: gatilho" },
  { color: LAB_COLORS.gain, text: "Verde: alvo ou ganho" },
  { color: LAB_COLORS.loss, text: "Vermelho: stop ou perda" },
];

function ChartLegend({ showDetails, onToggleDetails }: ChartLegendProps) {
  return (
    <div
      style={{
        display: "flex",
        gap: 16,
        flexWrap: "wrap",
        alignItems: "center",
        marginTop: 14,
        fontSize: 12,
        color: "#475569",
      }}
    >
      {ITEMS.map((item) => (
        <span key={item.text}>
          <span
            aria-hidden
            style={{
              display: "inline-block",
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: item.color,
              marginRight: 6,
            }}
          />
          {item.text}
        </span>
      ))}
      <button
        type="button"
        aria-pressed={showDetails}
        onClick={onToggleDetails}
        style={{
          marginLeft: "auto",
          padding: "6px 12px",
          borderRadius: 8,
          border: `1px solid ${showDetails ? "#818cf8" : "#cbd5e1"}`,
          background: showDetails ? "#eef2ff" : "#ffffff",
          color: "#0f172a",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        Detalhes
      </button>
    </div>
  );
}

export default ChartLegend;
