import type { LabEvolutionStep } from "../../services/labApi";

/** Indicadores com lado: abaixo do limite, estão contra a operação. */
export const SIDED = [
  { key: "side_rsi", label: "RSI a favor", digits: 1, limit: 50 },
  { key: "macd_favor", label: "MACD a favor", digits: 2, limit: 0 },
  { key: "ema200_favor", label: "EMA 200 a favor (ATR)", digits: 2, limit: 0 },
  { key: "vwap_favor", label: "VWAP a favor (ATR)", digits: 2, limit: 0 },
] as const;

export type SidedKey = (typeof SIDED)[number]["key"];

/** Hora da primeira vela em que o indicador ficou contra, ou null se nunca ficou. */
export function firstAgainst(steps: LabEvolutionStep[], key: SidedKey): number | null {
  const limit = SIDED.find((item) => item.key === key)?.limit ?? 0;
  const step = steps.find((item) => {
    const value = item.features[key];
    return value !== null && value !== undefined && value < limit;
  });
  return step?.time ?? null;
}
