import type { LabStatus, LabTrade } from "../services/labApi";

const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "Europe/Lisbon",
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "Europe/Lisbon",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const TIME = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "Europe/Lisbon",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatLabDateTime = (seconds: number) =>
  DATE_TIME.format(seconds * 1000).replace(",", "");
export const formatLabDate = (seconds: number) => DATE.format(seconds * 1000);
export const formatLabTime = (seconds: number) => TIME.format(seconds * 1000);

/**
 * Marca do eixo do gráfico. Nos tipos 0, 1 e 2 (ano, mês e dia) mostra a data; nos
 * outros, a hora. Sem isto, o gráfico de 1d repete "00:00" em todas as marcas.
 */
export const formatAxisTick = (seconds: number, tickType: number) =>
  tickType <= 2 ? DATE.format(seconds * 1000).slice(0, 5) : formatLabTime(seconds);

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined) return "-";
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Resultado em R, sempre com sinal. 1R é o valor arriscado até o stop. */
export function formatR(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined) return "-";
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(rounded), digits)}R`;
}

export const formatPercent = (value: number | null | undefined) =>
  value === null || value === undefined ? "-" : `${formatNumber(value, 1)}%`;

export const LAB_COLORS = {
  gain: "#15803d",
  loss: "#b91c1c",
  neutral: "#64748b",
  entry: "#2563eb",
  waiting: "#b45309",
};

export const STATUS_LABEL: Record<LabStatus, string> = {
  armed: "Armada",
  open: "Aberta",
  gain: "No alvo",
  loss: "No stop",
  timeout: "Tempo esgotado",
  not_filled: "Não executada",
};

/** Verde só quando sobra dinheiro depois das taxas, como no gráfico. */
export function statusColor(trade: Pick<LabTrade, "status" | "net_r">): string {
  if (trade.net_r !== null) {
    return trade.net_r > 0 ? LAB_COLORS.gain : LAB_COLORS.loss;
  }
  if (trade.status === "open") return LAB_COLORS.entry;
  if (trade.status === "armed") return LAB_COLORS.waiting;
  return LAB_COLORS.neutral;
}
