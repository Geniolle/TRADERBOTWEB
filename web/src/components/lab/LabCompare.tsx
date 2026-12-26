import useLabQuery from "../../hooks/useLabQuery";
import { labPath, type LabCompareRow, type LabOptions } from "../../services/labApi";
import { formatNumber, formatR } from "../../utils/labFormat";
import { card, hint, left, table, td, th, title } from "./labStyles";

export default function LabCompare({
  options,
  symbol,
  strategy,
  timeframe,
  onPick,
}: {
  options: LabOptions;
  symbol: string;
  strategy: string;
  timeframe: string;
  onPick: (strategy: string, timeframe: string) => void;
}) {
  const { data, error, loading } = useLabQuery<LabCompareRow[]>(
    labPath("/compare", { symbol }),
  );

  return (
    <section style={card}>
      <h2 style={title}>Todas as estratégias em {symbol}</h2>
      <p style={hint}>
        Média final por operação com as regras padrão, já com taxas. Entre parênteses, a
        média sem taxas. Clique para abrir.
      </p>
      {error && <p role="alert">{error}</p>}
      {!data && loading && <p style={hint}>Calculando 12 meses de cada estratégia.</p>}
      {data && (
        <div style={{ overflowX: "auto", opacity: loading ? 0.5 : 1 }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={{ ...th, ...left }}>Estratégia</th>
                {options.timeframes.map((item) => (
                  <th key={item} style={th}>
                    {item}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {options.strategies.map((item) => (
                <tr key={item.key}>
                  <td style={{ ...td, ...left }}>{item.name}</td>
                  {options.timeframes.map((tf) => {
                    const row = data.find(
                      (entry) => entry.strategy === item.key && entry.timeframe === tf,
                    );
                    if (!row) return <td key={tf} style={td}>-</td>;
                    const active = item.key === strategy && tf === timeframe;
                    const won = (row.train_net_r ?? 0) > 0 && (row.test_net_r ?? 0) > 0;
                    const blurred = row.closed > 0 && row.ambiguous / row.closed > 0.1;
                    return (
                      <td key={tf} style={{ ...td, padding: 4 }}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => onPick(item.key, tf)}
                          style={{
                            width: "100%",
                            padding: "6px 8px",
                            borderRadius: 8,
                            border: `1px solid ${active ? "#818cf8" : "transparent"}`,
                            background: active ? "#eef2ff" : won ? "#dcfce7" : "transparent",
                            font: "inherit",
                            color: "inherit",
                            textAlign: "right",
                            cursor: "pointer",
                          }}
                        >
                          <strong>{formatR(row.average_net_r)}</strong> (
                          {formatR(row.average_gross_r)})
                          <div style={{ fontSize: 12, color: "#475569" }}>
                            {blurred
                              ? "não dá para medir bem"
                              : `${formatNumber(row.closed)} operações`}
                          </div>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
