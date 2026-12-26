import { useState, type ReactNode } from "react";

import useLabQuery from "../../hooks/useLabQuery";
import type {
  LabBootstrap,
  LabRobustness as Robustness,
  LabSensitivity,
  LabWalkForward,
} from "../../services/labApi";
import { formatLabDate, formatNumber, formatR } from "../../utils/labFormat";
import { badge, button, card, control, hint, left, table, td, th, title } from "./labStyles";
import {
  formatParam,
  MIN_CELL_TRADES,
  PARAM_LABEL,
  readBootstrap,
  readSensitivity,
  readWalkForward,
  riskPerTrade,
  type Reading,
} from "./robustness";

const TONE = {
  good: badge("#14532d", "#dcfce7"),
  bad: badge("#7f1d1d", "#fee2e2"),
  unsure: badge("#78350f", "#fef3c7"),
};

function Test(props: { name: string; question: string; reading: Reading; children: ReactNode }) {
  const { name, question, reading, children } = props;
  return (
    <div style={{ borderTop: "1px solid #dbe2ea", paddingTop: 16, minWidth: 0 }}>
      <h3 style={{ margin: 0, fontSize: 15, color: "#0f172a" }}>{name}</h3>
      <p style={{ ...hint, margin: "2px 0 8px" }}>{question}</p>
      <p style={{ margin: "0 0 12px", fontSize: 14, lineHeight: 1.6, color: "#0f172a" }}>
        <span style={TONE[reading.tone]}>{reading.title}</span> {reading.text}
      </p>
      {children}
    </div>
  );
}

function cellColor(value: number | null, closed: number): string {
  if (value === null || closed < MIN_CELL_TRADES) return "#f1f5f9";
  if (value > 0) return value >= 0.1 ? "#86efac" : "#dcfce7";
  return value <= -0.1 ? "#fecaca" : "#fef2f2";
}

function SensitivityMap({ test }: { test: LabSensitivity }) {
  // Com um ajuste só, o mapa vira uma linha.
  const [columns, rows] = test.axes;
  const cells = new Map(test.cells.map((cell) => [cell.values.join("|"), cell]));
  const chosen = test.chosen.join("|");
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ ...table, width: "auto" }}>
        <caption style={{ ...hint, margin: 0, textAlign: "left", captionSide: "bottom", paddingTop: 8 }}>
          Média final por operação. O ponto escolhido tem borda azul. Cinza: menos de{" "}
          {MIN_CELL_TRADES} operações.
        </caption>
        <thead>
          <tr>
            <th style={{ ...th, ...left }}>{rows ? PARAM_LABEL[rows.param] : ""}</th>
            <th style={{ ...th, textAlign: "center" }} colSpan={columns.values.length}>
              {PARAM_LABEL[columns.param]}
            </th>
          </tr>
          <tr>
            <th style={th} aria-label="Valores" />
            {columns.values.map((value) => (
              <th key={value} style={th} scope="col">
                {formatParam(value)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(rows?.values ?? [null]).map((row) => (
            <tr key={row}>
              <th style={th} scope="row">
                {row === null ? "Média" : formatParam(row)}
              </th>
              {columns.values.map((column) => {
                const key = row === null ? `${column}` : `${column}|${row}`;
                const cell = cells.get(key);
                return (
                  <td
                    key={column}
                    title={`${formatNumber(cell?.closed)} operações`}
                    aria-current={key === chosen ? "true" : undefined}
                    style={{
                      ...td,
                      background: cellColor(cell?.average_net_r ?? null, cell?.closed ?? 0),
                      border: "2px solid #ffffff",
                      outline: key === chosen ? "2px solid #2563eb" : undefined,
                      outlineOffset: -2,
                      fontWeight: key === chosen ? 700 : 400,
                    }}
                  >
                    {formatR(cell?.average_net_r)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WalkForwardTable({ test }: { test: LabWalkForward }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={table}>
        <thead>
          <tr>
            <th style={{ ...th, ...left }}>Período de teste</th>
            {test.params.map((param) => (
              <th key={param} style={th}>
                {PARAM_LABEL[param]}
              </th>
            ))}
            <th style={th}>Média na escolha</th>
            <th style={th}>Executadas</th>
            <th style={th}>Média no teste</th>
            <th style={th}>Total</th>
          </tr>
        </thead>
        <tbody>
          {test.folds.map((fold) => (
            <tr key={fold.test_start}>
              <td style={{ ...td, ...left }}>
                {formatLabDate(fold.test_start)} a {formatLabDate(fold.test_end)}
              </td>
              {test.params.map((param, index) => (
                <td key={param} style={td}>
                  {fold.chosen ? formatParam(fold.chosen[index]) : "-"}
                </td>
              ))}
              <td style={td}>{formatR(fold.train_net_r)}</td>
              <td style={td}>{formatNumber(fold.closed)}</td>
              <td style={td}>{formatR(fold.test_net_r)}</td>
              <td style={td}>{formatR(fold.total_net_r, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Queda é um tamanho, por isso sai sem sinal. */
const drop = (value: number | null) => (value === null ? "-" : `${formatNumber(value, 1)}R`);

function BootstrapNumbers({ test }: { test: LabBootstrap }) {
  const [limit, setLimit] = useState(20);
  if (test.verdict === "few_data") return null;
  const risk = riskPerTrade(test, limit);
  const rows: Array<[string, string]> = [
    ["Maior queda no histórico", drop(test.history_drawdown_r)],
    ["Maior queda no caminho do meio", drop(test.median_drawdown_r)],
    ["Maior queda em 95% dos caminhos, até", drop(test.drawdown_95_r)],
    ["Resultado final no caminho do meio", formatR(test.final_50_r, 1)],
    [
      "Resultado final em 90% dos caminhos",
      `${formatR(test.final_5_r, 1)} a ${formatR(test.final_95_r, 1)}`,
    ],
  ];
  return (
    <>
      <table style={{ ...table, maxWidth: 520 }}>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th scope="row" style={{ ...td, ...left, fontWeight: 400 }}>
                {label}
              </th>
              <td style={td}>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(test.average_net_r ?? 0) > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "end", marginTop: 14 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13, color: "#475569" }}>
            Queda máxima que aceito (%)
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              style={{ ...control, width: 130 }}
              value={Number.isNaN(limit) ? "" : limit}
              onChange={(event) => setLimit(event.target.valueAsNumber)}
            />
          </label>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: "#0f172a" }}>
            {risk === null ? (
              "Informe um valor de 1 a 100."
            ) : (
              <>
                Risco por operação que caberia: <strong>{formatNumber(risk, 2)}%</strong> do capital
                inicial, sem juros compostos.
              </>
            )}
          </p>
        </div>
      ) : (
        <p style={{ ...hint, margin: "12px 0 0" }}>
          Sem lucro, nenhum tamanho de risco resolve. Por isso não há risco sugerido.
        </p>
      )}
    </>
  );
}

export default function LabRobustness({ path, filterCount }: { path: string; filterCount: number }) {
  const [asked, setAsked] = useState<string | null>(null);
  const running = asked === path;
  const { data, error, loading, fresh } = useLabQuery<Robustness>(running ? path : null);
  const result = fresh ? data : null;

  return (
    <section style={card} aria-busy={loading}>
      <h2 style={title}>Testes de robustez</h2>
      <p style={hint}>
        Mostram se o resultado se sustenta ou se foi sorte do histórico. Usam os ajustes
        {filterCount > 0 ? " e os indicadores marcados" : ""} desta página.
      </p>

      {!running && (
        <button type="button" style={button()} onClick={() => setAsked(path)}>
          Rodar testes
        </button>
      )}
      <div role="status" style={{ fontSize: 14, color: "#475569" }}>
        {loading && "Calculando. Em 5m pode levar cerca de meio minuto."}
      </div>
      {error && (
        <div role="alert" style={{ fontSize: 14, color: "#7f1d1d" }}>
          {error}{" "}
          <button type="button" style={button()} onClick={() => setAsked(null)}>
            Voltar
          </button>
        </div>
      )}

      {result && (
        <div style={{ display: "grid", gap: 20, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "#0f172a" }}>
            <span style={result.passed ? TONE.good : TONE.bad}>
              {result.passed ? "Passou nos 3" : "Não passou nos 3"}
            </span>{" "}
            {result.passed
              ? "É um bom sinal, não uma garantia. Confirme em outro ativo e acompanhe ao vivo."
              : "Não há base para confiar nesta configuração."}
          </p>
          <Test
            name="1. Sensibilidade"
            question="Mudando um pouco os ajustes, o resultado continua bom?"
            reading={readSensitivity(result.sensitivity)}
          >
            <SensitivityMap test={result.sensitivity} />
          </Test>
          <Test
            name="2. Walk-forward"
            question="Os melhores ajustes de metade do histórico continuam bons no período seguinte?"
            reading={readWalkForward(result.walk_forward)}
          >
            <WalkForwardTable test={result.walk_forward} />
            {filterCount > 0 && (
              <p style={{ ...hint, margin: "10px 0 0" }}>
                Se você marcou os indicadores depois de ver este histórico, este teste fica mais
                fácil do que a realidade. Só os meses futuros confirmam.
              </p>
            )}
          </Test>
          <Test
            name="3. Bootstrap em blocos"
            question={`Sorteia ${formatNumber(result.bootstrap.paths)} vezes blocos de ${result.bootstrap.block} operações seguidas. Que queda esperar?`}
            reading={readBootstrap(result.bootstrap)}
          >
            <BootstrapNumbers test={result.bootstrap} />
          </Test>
        </div>
      )}
    </section>
  );
}
