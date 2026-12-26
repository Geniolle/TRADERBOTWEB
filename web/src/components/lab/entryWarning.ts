import type { LabTrade } from "../../services/labApi";
import { formatNumber } from "../../utils/labFormat";

/**
 * Medido em 12 meses (BTC e ETH em 5m, 15m e 1h), com taxa de 0,1% por lado. Com o stop
 * mais perto que isto, as taxas custam mais de 0,5R por operação.
 */
const MIN_STOP_PERCENT = 0.5;
/** Compra e venda custam 0,2% do preço: um alvo mais perto que isto não paga as taxas. */
const MIN_TARGET_PERCENT = 0.2;

/** Só estratégias medidas. A nota diz o que ainda acontece com quem passa pela regra. */
const RULES: Record<string, { minTarget?: number; note: string }> = {
  pullback: {
    note: `O stop está a menos de ${formatNumber(MIN_STOP_PERCENT, 1)}% da entrada e as taxas pesam demais. Sem o aviso, a operação também não é garantida: em 12 meses, o pullback com stop maior ainda perdeu depois das taxas.`,
  },
  ff_fd: {
    minTarget: MIN_TARGET_PERCENT,
    note: `O stop está a menos de ${formatNumber(MIN_STOP_PERCENT, 1)}% da entrada, ou o alvo a menos de ${formatNumber(MIN_TARGET_PERCENT, 1)}%, e as taxas pesam demais. Sem o aviso, a operação também não é garantida: em 12 meses, a FF/FD que passou por essa regra ainda perdeu depois das taxas.`,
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
  const stopAt = distancePercent(entry, stop);
  const targetAt = distancePercent(entry, target);
  const reasons: string[] = [];
  if (rule.minTarget !== undefined && targetAt < rule.minTarget) {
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
