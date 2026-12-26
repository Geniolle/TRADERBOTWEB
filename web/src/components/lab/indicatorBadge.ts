import type { LabIndicator } from "../../services/labApi";

export function indicatorBadge(
  row: Pick<LabIndicator, "verdict" | "profitable" | "maybe_luck">,
): { text: string; color: string; background: string } {
  if (row.verdict === "selected") {
    return { text: "Em uso", color: "#3730a3", background: "#eef2ff" };
  }
  if (row.verdict === "few_data") {
    return { text: "Poucos dados", color: "#475569", background: "#f1f5f9" };
  }
  if (row.verdict === "rejected") {
    return { text: "Reprovado", color: "#991b1b", background: "#fef2f2" };
  }
  if (row.verdict === "cost_only") {
    return {
      text: "Só reduz o peso da taxa",
      color: "#475569",
      background: "#f1f5f9",
    };
  }
  const luck = row.maybe_luck ? ", pode ser sorte" : "";
  return row.profitable
    ? { text: `Aprovado${luck}`, color: "#14532d", background: "#dcfce7" }
    : {
        text: `Melhora, mas ainda perde${luck}`,
        color: "#78350f",
        background: "#fef3c7",
      };
}
