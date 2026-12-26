import type { LabIndicator } from "../../services/labApi";
import { formatNumber, formatR } from "../../utils/labFormat";
import { indicatorBadge } from "./indicatorBadge";
import { badge, card, hint, left, table, td, th, title } from "./labStyles";

const ORDER: Record<LabIndicator["verdict"], number> = {
  selected: 0,
  approved: 1,
  cost_only: 2,
  rejected: 3,
  few_data: 4,
};

export default function LabIndicators({
  indicators,
  selected,
  onToggle,
}: {
  indicators: LabIndicator[];
  selected: string[];
  onToggle: (key: string) => void;
}) {
  const rows = [...indicators].sort(
    (a, b) =>
      ORDER[a.verdict] - ORDER[b.verdict] ||
      Math.min(b.train_gross_change ?? -9, b.test_gross_change ?? -9) -
        Math.min(a.train_gross_change ?? -9, a.test_gross_change ?? -9),
  );

  return (
    <section style={card}>
      <h2 style={title}>Indicadores</h2>
      <p style={hint}>
        O que muda se você só operar quando o indicador concorda. Marque um ou mais para
        usar como filtro: a simulação roda de novo com ele. Os números desta tabela são uma
        estimativa sobre as operações atuais. Aprovado é o que melhora o sinal e o
        resultado final nos dois períodos, com 30 operações ou mais em cada.
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={table}>
          <thead>
            <tr>
              <th style={{ ...th, ...left }}>Indicador</th>
              <th style={{ ...th, ...left }}>Avaliação</th>
              <th style={th}>Operações</th>
              <th style={th}>Efeito no sinal, procura</th>
              <th style={th}>Efeito no sinal, conferência</th>
              <th style={th}>Média final, procura</th>
              <th style={th}>Média final, conferência</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const view = indicatorBadge(row);
              return (
                <tr key={row.key}>
                  <td style={{ ...td, ...left, minWidth: 260 }}>
                    <label
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(row.key)}
                        onChange={() => onToggle(row.key)}
                      />
                      {row.label}
                    </label>
                  </td>
                  <td style={{ ...td, ...left }}>
                    <span style={badge(view.color, view.background)}>{view.text}</span>
                  </td>
                  <td style={td}>{formatNumber(row.train_count + row.test_count)}</td>
                  <td style={td}>{formatR(row.train_gross_change)}</td>
                  <td style={td}>{formatR(row.test_gross_change)}</td>
                  <td style={td}>{formatR(row.train_net_r)}</td>
                  <td style={td}>{formatR(row.test_net_r)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p style={{ ...hint, margin: "12px 0 0" }}>
        São {indicators.length} indicadores testados de uma vez, então um ou outro sempre
        parece bom por acaso. Confie mais no que também é aprovado no outro ativo.
      </p>
    </section>
  );
}
