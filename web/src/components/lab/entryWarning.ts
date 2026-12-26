import type { LabTrade } from "../../services/labApi";

/**
 * Medido em 12 meses de pullback (BTC e ETH em 5m, 15m e 1h): com o stop mais perto
 * que isto, as taxas custam mais de 0,5R por operação. Não foi medido em outras estratégias.
 */
export const MIN_STOP_PERCENT = 0.5;

type Levels = Pick<LabTrade, "entry" | "stop">;

export const stopPercent = ({ entry, stop }: Levels) =>
  (Math.abs(entry - stop) / entry) * 100;

export const shouldAvoid = (strategy: string, trade: Levels) =>
  strategy === "pullback" && stopPercent(trade) < MIN_STOP_PERCENT;
