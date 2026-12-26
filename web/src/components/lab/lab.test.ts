import { describe, expect, it } from "vitest";

import type {
  LabBootstrap,
  LabReport,
  LabSensitivity,
  LabSummary,
  LabTrade,
} from "../../services/labApi";
import { formatR } from "../../utils/labFormat";
import { buildTradeMarkers } from "../chart/labTradeLayer";
import { avoidReasons } from "./entryWarning";
import { firstAgainst } from "./evolution";
import { indicatorBadge } from "./indicatorBadge";
import { labVerdict } from "./labVerdict";
import { readSensitivity, riskPerTrade } from "./robustness";

const summary = (gross: number, net: number, extra: Partial<LabSummary> = {}) =>
  ({
    closed: 100,
    ambiguous: 0,
    average_gross_r: gross,
    average_net_r: net,
    ...extra,
  }) as LabSummary;
const verdict = (total: LabSummary, train = total, test = total) =>
  labVerdict({ total, train, test } as LabReport);

describe("labVerdict", () => {
  it("só dá sinal verde quando ganha nos dois períodos", () => {
    expect(verdict(summary(0.4, 0.2)).tone).toBe("good");
    expect(verdict(summary(0.4, 0.2), summary(0.5, 0.4), summary(0, -0.1)).tone).toBe(
      "unsure",
    );
  });
  it("não dá sinal verde quando a média pode ser acaso", () => {
    expect(verdict(summary(0.2, 0.04, { maybe_luck: true })).tone).toBe("unsure");
  });
  it("separa sinal ruim de taxa alta", () => {
    expect(verdict(summary(-0.1, -0.5)).title).toBe("Perde mesmo sem taxas.");
    expect(verdict(summary(0.1, -0.5)).title).toBe("As taxas comem o ganho.");
  });
  it("não julga com poucos dados nem com velas ambíguas", () => {
    expect(verdict(summary(1, 1, { closed: 29 })).title).toBe("Poucos dados.");
    expect(verdict(summary(1, 1, { ambiguous: 40 })).tone).toBe("unsure");
  });
});

it("avisa na própria etiqueta quando o indicador melhora mas ainda perde", () => {
  const row = { verdict: "approved", maybe_luck: false } as const;
  expect(indicatorBadge({ ...row, profitable: false }).text).toBe(
    "Melhora, mas ainda perde",
  );
  expect(indicatorBadge({ ...row, profitable: true }).text).toBe("Aprovado");
});

it("acha a vela em que cada indicador virou contra", () => {
  const step = (time: number, side_rsi: number | null, macd_favor: number) => ({
    time,
    close_r: 0,
    features: { side_rsi, macd_favor },
  });
  const steps = [step(300, null, -1), step(600, 50, 2), step(900, 49.9, -3)];
  expect(firstAgainst(steps, "side_rsi")).toBe(900);
  expect(firstAgainst(steps, "macd_favor")).toBe(300);
  expect(firstAgainst(steps.slice(0, 2), "side_rsi")).toBeNull();
});

describe("avoidReasons", () => {
  const count = (strategy: string, stop: number, target: number) =>
    avoidReasons(strategy, { entry: 1000, stop, target }).length;
  it("avisa quando o stop é curto, na compra e na venda", () => {
    expect(count("pullback", 995.1, 1007)).toBe(1);
    expect(count("pullback", 1004.9, 993)).toBe(1);
    expect(count("pullback", 995, 1007.5)).toBe(0);
  });
  it("na FF/FD também avisa quando o alvo não paga as taxas", () => {
    expect(count("ff_fd", 994, 1001.9)).toBe(1);
    expect(count("ff_fd", 1004, 998.1)).toBe(2);
    expect(count("ff_fd", 994, 1002)).toBe(0);
  });
  it("não opina sobre estratégia que não foi medida", () => {
    expect(count("ema_cross", 999, 1001)).toBe(0);
  });
});

describe("buildTradeMarkers", () => {
  const trade = {
    side: "buy",
    status: "gain",
    trigger_time: 300,
    fill_time: 600,
    exit_time: 900,
    net_r: 1.2,
  } as LabTrade;

  it("marca gatilho, execução e saída", () => {
    const markers = buildTradeMarkers(trade, new Set([300, 600, 900]));
    expect(markers.map((item) => item.shape)).toEqual(["circle", "arrowUp", "square"]);
    expect(markers[2].text).toBe("Saiu +1,20R");
  });
  it("não mostra seta de execução numa ordem que não executou", () => {
    const missed = { ...trade, status: "not_filled", fill_time: null, net_r: null };
    const markers = buildTradeMarkers(missed as LabTrade, new Set([300, 600, 900]));
    expect(markers).toHaveLength(1);
    expect(markers[0].text).toBe("Gatilho, não executou");
  });
  it("ignora horários que não estão no gráfico", () => {
    expect(buildTradeMarkers(trade, new Set([600]))).toHaveLength(1);
  });
});

it("formata R com sinal e sem menos zero", () => {
  expect(formatR(-0.001)).toBe("0,00R");
  expect(formatR(-1.5)).toBe("−1,50R");
});

describe("testes de robustez", () => {
  it("só sugere risco quando há lucro e o limite é válido", () => {
    const test = { average_net_r: 0.1, drawdown_95_r: 40 } as LabBootstrap;
    expect(riskPerTrade(test, 20)).toBe(0.5);
    expect(riskPerTrade({ ...test, average_net_r: -0.1 }, 20)).toBeNull();
    expect(riskPerTrade(test, Number.NaN)).toBeNull();
  });
  it("chama de sorte um ponto bom isolado", () => {
    const test = { verdict: "isolated", neighbors: 8, good_neighbors: 1 } as LabSensitivity;
    expect(readSensitivity(test)).toMatchObject({ tone: "bad", title: "Provável sorte." });
  });
});
