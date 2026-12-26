import useLabQuery from "../../hooks/useLabQuery";
import { labPath, type LabCompareRow, type LabOptions } from "../../services/labApi";
import { formatNumber, formatR } from "../../utils/labFormat";
import { bestTimeframe, isSolid, measurable } from "./bestTimeframe";
import { card, hint, left, table, td, th, title } from "./labStyles";

function Best({ row }: { row: LabCompareRow | null }) {
  if (!row) return <>-</>;
  const verdict =
    (row.average_net_r ?? 0) <= 0
      ? "ainda perde"
      : isSolid(row)
        ? "ganhou"
        : "pode ser acaso";
  return (
    <>
      <strong>{row.timeframe}</strong>
      <div style={{ fontSize: 12, color: "#475569" }}>{verdict}</div>
    </>
  );
}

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
        Média final por operação com as regras padrão, já com taxas, e a parte das
        operações que deu lucro. Verde só quando ganhou no período antigo e no recente e a
        média não cabe no acaso. &quot;Sem medida&quot;: menos de 30 operações, ou alvo e stop na
        mesma vela em mais de 10% delas. Histórico: 90 dias em 1m, 6 meses em 3m, 12 meses de 5m a
        1h, 4 anos em 4h e desde 2017 em 1d. Clique para abrir.
      </p>
      {error && <p role="alert">{error}</p>}
      {!data && loading && <p style={hint}>Calculando todas as estratégias em todos os tempos. Pode levar meio minuto.</p>}
      {data && (
        <div style={{ overflowX: "auto", opacity: loading ? 0.5 : 1 }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={{ ...th, ...left }}>Estratégia</th>
                <th style={{ ...th, ...left }}>Melhor tempo</th>
                {options.timeframes.map((item) => (
                  <th key={item} style={{ ...th, padding: "8px 6px" }}>
                    {item}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {options.strategies.map((item) => (
                <tr key={item.key}>
                  <td style={{ ...td, ...left }}>{item.name}</td>
                  <td style={{ ...td, ...left }}>
                    <Best row={bestTimeframe(data, item.key)} />
                  </td>
                  {options.timeframes.map((tf) => {
                    const row = data.find(
                      (entry) => entry.strategy === item.key && entry.timeframe === tf,
                    );
                    if (!row) return <td key={tf} style={td}>-</td>;
                    const active = item.key === strategy && tf === timeframe;
                    const won = isSolid(row);
                    return (
                      <td key={tf} style={{ ...td, padding: "4px 0" }}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => onPick(item.key, tf)}
                          style={{
                            width: "100%",
                            padding: 6,
                            borderRadius: 8,
                            border: `1px solid ${active ? "#818cf8" : "transparent"}`,
                            background: active ? "#eef2ff" : won ? "#dcfce7" : "transparent",
                            font: "inherit",
                            color: "inherit",
                            textAlign: "right",
                            cursor: "pointer",
                          }}
                        >
                          <strong>{formatR(row.average_net_r)}</strong>
                          <div style={{ fontSize: 12, color: "#475569" }}>
                            {measurable(row)
                              ? `${formatNumber(row.positive_rate)}% de ${formatNumber(row.closed)}`
                              : "sem medida"}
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
