// web/src/components/chart/utils/chartFormatters.ts

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

// pt-BR: separador de milhar "." e decimal ",". 2 casas; abaixo de 1, até 6.
export function formatChartPrice(value: number): string {
  if (!Number.isFinite(value)) return "-";
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(value) >= 1 ? 2 : 6,
  }).format(value);
}

export function formatPrice(value: number): string {
  return formatChartPrice(value);
}