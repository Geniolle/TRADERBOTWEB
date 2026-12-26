import type { CSSProperties } from "react";

export const card: CSSProperties = {
  border: "1px solid #dbe2ea",
  borderRadius: 16,
  padding: 20,
  background: "#ffffff",
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
  minWidth: 0,
};
export const title: CSSProperties = {
  margin: 0,
  fontSize: 18,
  fontWeight: 700,
  color: "#0f172a",
};
export const hint: CSSProperties = {
  margin: "4px 0 14px",
  fontSize: 13,
  lineHeight: 1.5,
  color: "#475569",
};
export const table: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 13,
  color: "#0f172a",
  fontVariantNumeric: "tabular-nums",
};
export const th: CSSProperties = {
  textAlign: "right",
  padding: "8px 10px",
  fontSize: 12,
  fontWeight: 600,
  color: "#475569",
  borderBottom: "1px solid #dbe2ea",
  whiteSpace: "nowrap",
};
export const td: CSSProperties = {
  textAlign: "right",
  padding: "8px 10px",
  borderBottom: "1px solid #eef2f7",
  whiteSpace: "nowrap",
};
export const left: CSSProperties = { textAlign: "left", whiteSpace: "normal" };
export const control: CSSProperties = {
  height: 36,
  padding: "0 10px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "#ffffff",
  color: "#0f172a",
  fontSize: 14,
  boxSizing: "border-box",
};
export const button = (active = false): CSSProperties => ({
  ...control,
  cursor: "pointer",
  fontWeight: 600,
  background: active ? "#eef2ff" : "#ffffff",
  borderColor: active ? "#818cf8" : "#cbd5e1",
});
export const badge = (color: string, background: string): CSSProperties => ({
  display: "inline-block",
  padding: "3px 8px",
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: "nowrap",
  color,
  background,
});
