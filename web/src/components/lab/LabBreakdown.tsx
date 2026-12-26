import type { LabBreakdownGroup } from "../../services/labApi";
import { LAB_COLORS, formatNumber, formatPercent, formatR } from "../../utils/labFormat";
import { card, hint, left, table, td, th, title } from "./labStyles";

function Bar({ value, scale }: { value: number | null; scale: number }) {
  const share = value === null ? 0 : Math.min(Math.abs(value) / scale, 1) * 50;
  const positive = (value ?? 0) >= 0;
  return (
    <div
      aria-hidden
      style={{ position: "relative", width: 90, height: 10, marginLeft: "auto" }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: positive ? "50%" : `${50 - share}%`,
          width: `${share}%`,
          background: positive ? LAB_COLORS.gain : LAB_COLORS.loss,
          borderRadius: positive ? "0 3px 3px 0" : "3px 0 0 3px",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: -3,
          bottom: -3,
          width: 1,
          background: "#94a3b8",
        }}
      />
    </div>
  );
}

export default function LabBreakdown({ groups }: { groups: LabBreakdownGroup[] }) {
  const scale = Math.max(
    0.1,
    ...groups.flatMap((group) =>
      group.rows
        .filter((row) => !row.few_data)
        .map((row) => Math.abs(row.average_gross_r ?? 0)),
    ),
  );

  return (
    <section style={card}>
      <h2 style={title}>Quando funciona e quando falha</h2>
      <p style={hint}>
        Como estava o mercado no gatilho. A barra é a média sem taxas: à direita ganha, à
        esquerda perde. Horários em UTC.
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))",
          gap: "20px 32px",
        }}
      >
        {groups.map((group) => (
          <div key={group.title} style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead>
                <tr>
                  <th style={{ ...th, ...left, color: "#0f172a" }}>{group.title}</th>
                  <th style={th}>Operações</th>
                  <th style={th}>No alvo</th>
                  <th style={th} colSpan={2}>
                    Sem taxas
                  </th>
                  <th style={th}>Final</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.label} style={{ color: row.few_data ? "#64748b" : undefined }}>
                    <td style={{ ...td, ...left }}>
                      {row.label}
                      {row.few_data ? " (poucos dados)" : ""}
                    </td>
                    <td style={td}>{formatNumber(row.count)}</td>
                    <td style={td}>{formatPercent(row.hit_rate)}</td>
                    <td style={{ ...td, paddingRight: 0 }}>
                      {!row.few_data && <Bar value={row.average_gross_r} scale={scale} />}
                    </td>
                    <td style={td}>{formatR(row.average_gross_r)}</td>
                    <td style={td}>{formatR(row.average_net_r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  );
}
