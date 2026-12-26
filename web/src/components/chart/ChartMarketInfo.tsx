// web/src/components/chart/ChartMarketInfo.tsx

type ChartMarketInfoProps = {
  marketLine: string;
  activeIndicatorLabels: string[];
};

function ChartMarketInfo({
  marketLine,
  activeIndicatorLabels,
}: ChartMarketInfoProps) {
  return (
    <div
      style={{
        marginBottom: 8,
        fontSize: 12,
        color: "#475569",
        lineHeight: 1.5,
      }}
    >
      <strong>Mercado:</strong> {marketLine}
      {activeIndicatorLabels.length > 0 && (
        <>
          {" · "}
          <strong>Indicadores:</strong> {activeIndicatorLabels.join(" • ")}
        </>
      )}
    </div>
  );
}

export default ChartMarketInfo;