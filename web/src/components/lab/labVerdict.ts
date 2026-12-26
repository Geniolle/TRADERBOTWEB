import type { LabReport } from "../../services/labApi";
import { formatPercent, formatR } from "../../utils/labFormat";

const MIN_TRADES = 30;

export type LabVerdict = {
  tone: "good" | "bad" | "unsure";
  title: string;
  text: string;
};

export function labVerdict({
  total,
  train,
  test,
}: Pick<LabReport, "total" | "train" | "test">): LabVerdict {
  if (train.closed < MIN_TRADES || test.closed < MIN_TRADES) {
    return {
      tone: "unsure",
      title: "Poucos dados.",
      text: `São precisas ${MIN_TRADES} operações em cada período. Há ${train.closed} na procura e ${test.closed} na conferência.`,
    };
  }
  const ambiguous = total.ambiguous / total.closed;
  if (ambiguous > 0.1) {
    return {
      tone: "unsure",
      title: "Este tempo gráfico não mede bem esta estratégia.",
      text: `Em ${formatPercent(ambiguous * 100)} das operações, alvo e stop caem na mesma vela. Não dá para saber qual veio antes, e aqui contam como stop. Use um tempo menor.`,
    };
  }
  const gross = total.average_gross_r ?? 0;
  const net = total.average_net_r ?? 0;
  if (gross <= 0) {
    return {
      tone: "bad",
      title: "Perde mesmo sem taxas.",
      text: `O sinal dá ${formatR(gross)} por operação. Com as taxas, ${formatR(net)}.`,
    };
  }
  if (net <= 0) {
    return {
      tone: "bad",
      title: "As taxas comem o ganho.",
      text: `O sinal dá ${formatR(gross)} por operação, mas sobra ${formatR(net)} depois das taxas.`,
    };
  }
  if ((train.average_net_r ?? 0) > 0 && (test.average_net_r ?? 0) > 0) {
    if (total.maybe_luck) {
      return {
        tone: "unsure",
        title: "Ganhou nos dois períodos, mas pode ser sorte.",
        text: `A média final de ${formatR(net)} é pequena para ${total.closed} operações. Não dá para separar do acaso.`,
      };
    }
    return {
      tone: "good",
      title: "Ganhou nos dois períodos.",
      text: `Média final de ${formatR(net)} por operação. Confirme em outro ativo antes de confiar.`,
    };
  }
  return {
    tone: "unsure",
    title: "Ganhou só em um dos períodos.",
    text: "O resultado não se repetiu. Não dá para confiar ainda.",
  };
}
