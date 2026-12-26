import type { LabTrade } from "../../services/labApi";
import { formatNumber } from "../../utils/labFormat";

/**
 * Medido em BTC e ETH, de 1m a 1d, com taxa de 0,1% por lado. Com o stop mais perto que
 * isto, as taxas custam cerca de 0,4R ou mais por operação.
 */
const MIN_STOP_PERCENT = 0.5;
/** Compra e venda custam 0,2% do preço: um alvo mais perto que isto não paga as taxas. */
const MIN_TARGET_PERCENT = 0.2;

const STOP = `o stop está a menos de ${formatNumber(MIN_STOP_PERCENT, 1)}% da entrada`;
const TARGET = `o alvo a menos de ${formatNumber(MIN_TARGET_PERCENT, 1)}%`;
const DISTANCE = { note: `Aparece quando ${STOP} ou ${TARGET}: as taxas pesam demais. Sem o aviso, a operação também não é garantida.` };

/** Sem `always`, a regra olha o stop e o alvo de cada operação. */
const RULES: Record<string, { note: string; always?: string }> = {
  pullback: DISTANCE,
  bollinger_reversal: DISTANCE,
  ff_fd: DISTANCE,
  bollinger_walk_the_band: DISTANCE,
  ema_cross: {
    note: "Vale para todas: o alvo desta estratégia é fixo em 0,15% e as taxas custam cerca de 0,2%.",
  },
  rsi_reversal: {
    note: "Vale para todas: a estratégia perdeu em todos os tempos gráficos medidos, e nenhum filtro separou as boas das ruins.",
    always:
      "Esta estratégia perdeu em todos os tempos gráficos medidos, e nenhum filtro separou as boas das ruins.",
  },
};

type Levels = Pick<LabTrade, "entry" | "stop" | "target">;

export const distancePercent = (entry: number, level: number) =>
  (Math.abs(entry - level) / entry) * 100;

export const warningNote = (strategy: string) => RULES[strategy]?.note ?? "";

/** Motivos para não entrar. Lista vazia: sem aviso. */
export function avoidReasons(strategy: string, { entry, stop, target }: Levels): string[] {
  const rule = RULES[strategy];
  if (!rule) return [];
  if (rule.always) return [rule.always];
  const stopAt = distancePercent(entry, stop);
  const targetAt = distancePercent(entry, target);
  const reasons: string[] = [];
  if (targetAt < MIN_TARGET_PERCENT) {
    reasons.push(
      `O alvo está a ${formatNumber(targetAt, 2)}% da entrada e as taxas custam cerca de 0,2%: mesmo no alvo, a operação perde.`,
    );
  }
  if (stopAt < MIN_STOP_PERCENT) {
    reasons.push(
      `O stop está a ${formatNumber(stopAt, 2)}% da entrada. Abaixo de ${formatNumber(MIN_STOP_PERCENT, 1)}%, as taxas pesam demais.`,
    );
  }
  return reasons;
}
