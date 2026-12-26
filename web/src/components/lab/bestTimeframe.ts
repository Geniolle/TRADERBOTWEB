import type { LabCompareRow } from "../../services/labApi";

const MIN_TRADES = 30;

/** Dá para confiar na média: operações suficientes e poucas com alvo e stop na mesma vela. */
export const measurable = (row: LabCompareRow) =>
  row.closed >= MIN_TRADES && row.ambiguous / row.closed <= 0.1;

/** Tempo gráfico com a melhor média final, já com taxas. */
export function bestTimeframe(
  rows: LabCompareRow[],
  strategy: string,
): LabCompareRow | null {
  return rows
    .filter((row) => row.strategy === strategy && measurable(row))
    .reduce<LabCompareRow | null>(
      (best, row) =>
        best === null || (row.average_net_r ?? -Infinity) > (best.average_net_r ?? -Infinity)
          ? row
          : best,
      null,
    );
}

/** Ganhou no período antigo e no recente, e a média não cabe no acaso. */
export const isSolid = (row: LabCompareRow) =>
  measurable(row) &&
  !row.maybe_luck &&
  (row.train_net_r ?? 0) > 0 &&
  (row.test_net_r ?? 0) > 0;
