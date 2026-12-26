import type { LabEvolutionStep, LabTrade } from "../../services/labApi";
import { LAB_COLORS, formatLabDateTime, formatNumber, formatR } from "../../utils/labFormat";
import { SIDED, firstAgainst } from "./evolution";
import { hint, left, table, td, th } from "./labStyles";

const headCell = { ...th, position: "sticky", top: 0, background: "#ffffff" } as const;

function moment(trade: LabTrade, time: number): string {
  return [
    time === trade.trigger_time && "Gatilho",
    time === trade.fill_time && "Executou",
    time === trade.exit_time && (trade.fill_time === null ? "Cancelada" : "Saída"),
  ]
    .filter(Boolean)
    .join(" e ");
}

export default function LabEvolution({
  trade,
  steps,
}: {
  trade: LabTrade;
  steps: LabEvolutionStep[];
}) {
  const turns = SIDED.map((item) => {
    const time = firstAgainst(steps, item.key);
    const name = item.label.replace(/ a favor.*/, "");
    if (time === null) return `${name} nunca`;
    return time === trade.trigger_time
      ? `${name} já no gatilho`
      : `${name} em ${formatLabDateTime(time)}`;
  });

  return (
    <section style={{ marginTop: 20 }}>
      <h3 style={{ margin: 0, fontSize: 15 }}>Evolução vela a vela</h3>
      <p style={hint}>
        Quando ficou contra a operação: {turns.join(", ")}. Vermelho é contra. Em
        &quot;a favor&quot;, o valor já considera compra ou venda: RSI acima de 50 e os
        outros acima de zero ajudam. Os valores são do fechamento de cada vela, e a saída
        pode acontecer antes dele.
      </p>
      <div
        role="region"
        aria-label="Evolução vela a vela"
        tabIndex={0}
        style={{ maxHeight: 340, overflow: "auto" }}
      >
        <table style={table}>
          <thead>
            <tr>
              <th style={{ ...headCell, ...left }}>Vela</th>
              <th style={{ ...headCell, ...left }}>Momento</th>
              <th style={headCell}>Preço até a entrada</th>
              {SIDED.map((item) => (
                <th key={item.key} style={headCell}>
                  {item.label}
                </th>
              ))}
              <th style={headCell}>ADX</th>
              <th style={headCell}>Volume</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step) => (
              <tr key={step.time}>
                <td style={{ ...td, textAlign: "left" }}>{formatLabDateTime(step.time)}</td>
                <td style={{ ...td, textAlign: "left", fontWeight: 600 }}>
                  {moment(trade, step.time)}
                </td>
                <td style={td}>{formatR(step.close_r)}</td>
                {SIDED.map(({ key, digits, limit }) => {
                  const value = step.features[key];
                  const against = value !== null && value !== undefined && value < limit;
                  return (
                    <td
                      key={key}
                      style={{ ...td, color: against ? LAB_COLORS.loss : undefined }}
                    >
                      {formatNumber(value, digits)}
                    </td>
                  );
                })}
                <td style={td}>{formatNumber(step.features.adx, 1)}</td>
                <td style={td}>{formatNumber(step.features.volume_ratio, 2)}x</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
