import type {
  LabBootstrap,
  LabGridParam,
  LabSensitivity,
  LabWalkForward,
} from "../../services/labApi";
import { formatNumber, formatPercent, formatR } from "../../utils/labFormat";

export type Reading = { tone: "good" | "bad" | "unsure"; title: string; text: string };

export const MIN_CELL_TRADES = 30;
const FEW = "São precisas pelo menos 30 operações para julgar.";

export const PARAM_LABEL: Record<LabGridParam, string> = {
  stop_atr: "Folga do stop (ATR)",
  reward_risk: "Alvo (vezes o risco)",
  entry_bars: "Velas para executar",
  timeout_bars: "Velas até desistir",
};

export const formatParam = (value: number) =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export function readSensitivity(test: LabSensitivity): Reading {
  const around = `${test.good_neighbors} de ${test.neighbors} vizinhos dão lucro depois das taxas.`;
  switch (test.verdict) {
    case "passed":
      return { tone: "good", title: "Passou.", text: `${around} O resultado não depende de um valor exato.` };
    case "isolated":
      return { tone: "bad", title: "Provável sorte.", text: `O ponto escolhido dá lucro, mas só ${around}` };
    case "losing":
      return {
        tone: "bad",
        title: "Não passou.",
        text:
          test.good_cells === 0
            ? `Nenhum dos ${test.cells.length} pontos dá lucro depois das taxas.`
            : `O ponto escolhido perde. ${test.good_cells} de ${test.cells.length} pontos dão lucro.`,
      };
    default:
      return { tone: "unsure", title: "Poucos dados.", text: FEW };
  }
}

export function readWalkForward(test: LabWalkForward): Reading {
  const numbers = `Média de ${formatR(test.train_net_r)} na escolha e ${formatR(test.test_net_r)} nos meses seguintes, em ${formatNumber(test.closed)} operações.`;
  switch (test.verdict) {
    case "passed":
      return { tone: "good", title: "Passou.", text: numbers };
    case "decayed":
      return {
        tone: "bad",
        title: "Perdeu força.",
        text: `${numbers} Manteve ${formatPercent(test.efficiency)}, e o mínimo é 50%.`,
      };
    case "losing":
      return { tone: "bad", title: "Não passou.", text: numbers };
    default:
      return { tone: "unsure", title: "Poucos dados.", text: FEW };
  }
}

export function readBootstrap(test: LabBootstrap): Reading {
  const chance = `${formatPercent(test.profit_chance)} dos caminhos terminam com lucro.`;
  switch (test.verdict) {
    case "passed":
      return { tone: "good", title: "Passou.", text: chance };
    case "fragile":
      return { tone: "bad", title: "Frágil.", text: `Só ${chance} O mínimo é 95%.` };
    case "losing":
      return { tone: "bad", title: "Não passou.", text: `A média final é negativa. ${chance}` };
    default:
      return { tone: "unsure", title: "Poucos dados.", text: FEW };
  }
}

/** Risco por operação, em %, para a queda do percentil 95 caber no limite. Sem juros compostos. */
export function riskPerTrade(test: LabBootstrap, maxDrawdown: number): number | null {
  if (!test.average_net_r || test.average_net_r <= 0 || !test.drawdown_95_r) return null;
  if (!(maxDrawdown > 0 && maxDrawdown <= 100)) return null;
  return maxDrawdown / test.drawdown_95_r;
}
