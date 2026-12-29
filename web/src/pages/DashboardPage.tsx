import { useEffect, useMemo, useState, type CSSProperties } from "react";

import ApiStatusCard from "../components/api/ApiStatusCard";
import SelectedCaseCard from "../components/cases/SelectedCaseCard";
import CandlesChartCard from "../components/chart/CandlesChartCard";
import { getCurrentPrice } from "../components/chart/hooks/useCurrentPrice";
import ChartDiagnosticsCard from "../components/diagnostics/ChartDiagnosticsCard";
import AppShell from "../components/layout/AppShell";
import PaperTradesCard from "../components/paper/PaperTradesCard";
import MarketFiltersCard from "../components/market/MarketFiltersCard";
import RunCasesCard from "../components/runs/RunCasesCard";
import RunHistoryCard from "../components/runs/RunHistoryCard";
import RunMetricsCard from "../components/runs/RunMetricsCard";
import RunSummaryCard from "../components/runs/RunSummaryCard";
import RealtimeOrdersCard from "../components/orders/RealtimeOrdersCard";
import StrategiesCard from "../components/strategies/StrategiesCard";
import {
  CHART_STRATEGY_HIGHLIGHT_MIN_SCORE,
  FORCED_REALTIME_SYMBOL,
  FORCED_REALTIME_TIMEFRAME,
  FORCE_REALTIME_TEST,
} from "../constants/config";
import useApiHealth from "../hooks/useApiHealth";
import useCandles from "../hooks/useCandles";
import useCandlestickChart from "../hooks/useCandlestickChart";
import useChartDerivedData from "../hooks/useChartDerivedData";
import useChartIndicators from "../hooks/useChartIndicators";
import useIndicatorSettings from "../hooks/useIndicatorSettings";
import useMarketCatalog from "../hooks/useMarketCatalog";
import useMarketProviders from "../hooks/useMarketProviders.ts";
import useRealtimeFeed from "../hooks/useRealtimeFeed";
import useRealtimeStrategyOrders, {
  type RealtimeStrategyCardBridgeItem,
} from "../hooks/useRealtimeStrategyOrders";
import useBinanceTestnetOrderHistory from "../hooks/useBinanceTestnetOrderHistory";
import useRunDetails from "../hooks/useRunDetails";
import useStageTests from "../hooks/useStageTests";
import useLabQuery from "../hooks/useLabQuery";
import LabLiveCard from "../components/lab/LabLiveCard";
import { labPath, type LabLive, type LabOptions } from "../services/labApi";
import useStrategies from "../hooks/useStrategies";

type TimeframeOption = {
  value: string;
  label: string;
};

type MarketStrategyCardBridgeItem = RealtimeStrategyCardBridgeItem;

const TIMEFRAME_STORAGE_KEY = "traderbot:selectedTimeframe";
const CHART_STRATEGY_STORAGE_KEY = "traderbot:selectedChartStrategyKey";
const LAB_STRATEGY_STORAGE_KEY = "traderbot:labStrategy";
const LAB_REFRESH_MS = 10_000;
const MARKET_STRATEGY_CARDS_EVENT = "traderbot:market-strategy-cards";

const TIMEFRAME_OPTIONS: TimeframeOption[] = [
  { value: "1m", label: "1m" },
  { value: "3m", label: "3m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "30m", label: "30m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1d", label: "1d" },
];

function readStoredTimeframe(): string {
  try {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(TIMEFRAME_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function readStoredChartStrategyKey(): string {
  try {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(CHART_STRATEGY_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function readStoredLabStrategy(): string {
  try {
    return window.localStorage.getItem(LAB_STRATEGY_STORAGE_KEY) || "pullback";
  } catch {
    return "pullback";
  }
}

function normalizeText(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeDirection(
  value: unknown,
): RealtimeStrategyCardBridgeItem["direction"] {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();

  if (normalized === "buy" || normalized === "sell" || normalized === "neutral") {
    return normalized;
  }

  return "neutral";
}

function normalizeStatus(
  value: unknown,
): RealtimeStrategyCardBridgeItem["status"] {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();

  if (
    normalized === "active" ||
    normalized === "waiting_trigger" ||
    normalized === "watching" ||
    normalized === "weak" ||
    normalized === "invalid"
  ) {
    return normalized;
  }

  return "invalid";
}

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => String(item ?? "").trim())
    .filter((item) => item.length > 0);
}

function normalizeMarketStrategyCards(
  value: unknown,
): MarketStrategyCardBridgeItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }

      const record = item as Record<string, unknown>;
      const id = String(record.id ?? "").trim();
      const title = String(record.title ?? "").trim();
      const score = Number(record.score ?? Number.NaN);
      const direction = normalizeDirection(record.direction);
      const status = normalizeStatus(record.status);
      const entry = normalizeOptionalText(record.entry);
      const invalidation = normalizeOptionalText(record.invalidation);
      const targets = normalizeStringList(record.targets);

      if (!id || !title || !Number.isFinite(score)) {
        return null;
      }

      return {
        id,
        title,
        score,
        direction,
        status,
        entry,
        invalidation,
        targets,
      };
    })
    .filter((item): item is MarketStrategyCardBridgeItem => item !== null);
}

export default function DashboardPage() {
  const { health, loadingHealth, healthError } = useApiHealth();

  const {
    providers,
    selectedProvider,
    setSelectedProvider,
    backendSelectedProvider,
    loadingProviders,
    providersError,
  } = useMarketProviders();

  const {
    marketTypes,
    selectedMarketType,
    setSelectedMarketType,
    selectedCatalog,
    setSelectedCatalog,
    catalogSymbols,
    selectedSymbol,
    setSelectedSymbol,
    availableCatalogs,
    selectedMarketTypeLabel,
    selectedCatalogLabel,
    selectedSymbolData,
    loadingMarketTypes,
    loadingCatalogs,
    loadingSymbols,
    marketTypesError,
    catalogsError,
    symbolsError,
  } = useMarketCatalog({
    selectedProvider,
  });

  const { strategies, loadingStrategies, strategiesError } = useStrategies();

  const {
    settings,
    setIndicatorEnabled,
    setBollingerPeriod,
    setBollingerStdDev,
  } = useIndicatorSettings();

  const [selectedTimeframe, setSelectedTimeframe] = useState<string>(() =>
    readStoredTimeframe(),
  );

  const [storedChartStrategyKey] = useState<string>(() =>
    readStoredChartStrategyKey(),
  );

  const [marketStrategyCards, setMarketStrategyCards] = useState<
    MarketStrategyCardBridgeItem[]
  >([]);

  useEffect(() => {
    try {
      if (typeof window === "undefined") return;

      if (selectedTimeframe) {
        window.localStorage.setItem(TIMEFRAME_STORAGE_KEY, selectedTimeframe);
      } else {
        window.localStorage.removeItem(TIMEFRAME_STORAGE_KEY);
      }
    } catch {
      // Ignora erros de localStorage
    }
  }, [selectedTimeframe]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleStrategyCardsEvent = (event: Event) => {
      const customEvent = event as CustomEvent<unknown>;
      setMarketStrategyCards(normalizeMarketStrategyCards(customEvent.detail));
    };

    window.addEventListener(
      MARKET_STRATEGY_CARDS_EVENT,
      handleStrategyCardsEvent as EventListener,
    );

    return () => {
      window.removeEventListener(
        MARKET_STRATEGY_CARDS_EVENT,
        handleStrategyCardsEvent as EventListener,
      );
    };
  }, []);

  // A Twelve Data não oferece velas de 3 minutos.
  const timeframeOptions = useMemo(() => {
    return selectedProvider === "twelvedata"
      ? TIMEFRAME_OPTIONS.filter((item) => item.value !== "3m")
      : TIMEFRAME_OPTIONS;
  }, [selectedProvider]);

  const isSelectedTimeframeValid = useMemo(() => {
    return timeframeOptions.some((item) => item.value === selectedTimeframe);
  }, [timeframeOptions, selectedTimeframe]);

  const effectiveSelectedTimeframe = useMemo(() => {
    return isSelectedTimeframeValid ? selectedTimeframe : "";
  }, [isSelectedTimeframeValid, selectedTimeframe]);

  const selectableStrategies = useMemo(() => {
    return strategies.filter((item) => item.enabled !== false);
  }, [strategies]);

  const effectiveSelectedChartStrategyKey = useMemo(() => {
    if (!storedChartStrategyKey) {
      return "";
    }

    const existsInSelectableList = selectableStrategies.some(
      (item) => item.key === storedChartStrategyKey,
    );

    return existsInSelectableList ? storedChartStrategyKey : "";
  }, [selectableStrategies, storedChartStrategyKey]);

  const selectedChartStrategy = useMemo(() => {
    return (
      selectableStrategies.find(
        (item) => item.key === effectiveSelectedChartStrategyKey,
      ) ?? null
    );
  }, [selectableStrategies, effectiveSelectedChartStrategyKey]);

  const isMarketSelectionComplete = useMemo(() => {
    if (FORCE_REALTIME_TEST) {
      return Boolean(FORCED_REALTIME_SYMBOL && FORCED_REALTIME_TIMEFRAME);
    }

    return Boolean(
      selectedMarketType &&
        selectedCatalog &&
        selectedSymbol &&
        effectiveSelectedTimeframe,
    );
  }, [
    selectedMarketType,
    selectedCatalog,
    selectedSymbol,
    effectiveSelectedTimeframe,
  ]);

  const effectiveChartMarketType = useMemo(() => {
    if (FORCE_REALTIME_TEST) return selectedMarketType;
    if (!isMarketSelectionComplete) return "";
    return selectedMarketType;
  }, [isMarketSelectionComplete, selectedMarketType]);

  const effectiveChartCatalog = useMemo(() => {
    if (FORCE_REALTIME_TEST) return selectedCatalog;
    if (!isMarketSelectionComplete) return "";
    return selectedCatalog;
  }, [isMarketSelectionComplete, selectedCatalog]);

  const effectiveChartSymbol = useMemo(() => {
    if (FORCE_REALTIME_TEST) return FORCED_REALTIME_SYMBOL;
    if (!isMarketSelectionComplete) return "";
    return selectedSymbol;
  }, [isMarketSelectionComplete, selectedSymbol]);

  const effectiveChartTimeframe = useMemo(() => {
    if (FORCE_REALTIME_TEST) return FORCED_REALTIME_TIMEFRAME;
    if (!isMarketSelectionComplete) return "";
    return effectiveSelectedTimeframe;
  }, [isMarketSelectionComplete, effectiveSelectedTimeframe]);

  const {
    candles,
    coverageMeta,
    setCandles,
    loadingCandles: loadingCandlesFromHttp,
    candlesError: candlesErrorFromHttp,
    reloadCandles,
  } = useCandles({
    effectiveChartSymbol,
    effectiveChartTimeframe,
    selectedProvider,
  });

  const {
    wsStatus,
    lastWsEvent,
    lastWsCloseCode,
    lastWsCloseReason,
    heartbeatCount,
    heartbeatMessage,
    candlesRefreshCount,
    candlesRefreshReason,
    lastCandleTick,
    liveStrategyStates,
    providerErrorMessage,
    hasLoadedInitialCandles,
    lastProviderUpdateLog,
    lastProviderUpdateAt,
    lastProviderReceivedAt,
    lastProviderUpdateEvent,
    lastProviderUpdateStatus,
  } = useRealtimeFeed({
    effectiveChartMarketType,
    effectiveChartCatalog,
    effectiveChartSymbol,
    effectiveChartTimeframe,
    selectedProvider,
    setCandles,
    reloadCandles,
  });

  const {
    stageTests,
    selectedRunId,
    runSearch,
    setRunSearch,
    filteredStageTests,
    loadingRuns,
    runsError,
    actionError,
    isClearingRuns,
    isCreatingRuns,
    runningStrategyKey,
    clearRuns,
    runStageTestByStrategy,
    lastExecutionLog,
    lastExecutionStatus,
  } = useStageTests({
    selectedSymbol: effectiveChartSymbol,
    selectedTimeframe: effectiveChartTimeframe,
    lastCandleTick,
  });

  const {
    runDetails,
    selectedCaseId,
    setSelectedCaseId,
    loadingRunDetails,
    runDetailsError,
  } = useRunDetails(selectedRunId);

  const {
    isEnabled: realtimeOrdersEnabled,
    minScore: realtimeOrdersMinScore,
    quoteOrderQty: realtimeOrdersQuoteQty,
    blockedReason: realtimeOrdersBlockedReason,
    orders: realtimeOrders,
    clearOrders: clearRealtimeOrders,
  } = useRealtimeStrategyOrders({
    symbol: effectiveChartSymbol,
    timeframe: effectiveChartTimeframe,
    strategyCards: marketStrategyCards,
    lastCandleTick,
  });

  const {
    loading: historyLoading,
    error: historyError,
    items: historyItems,
    lastUpdatedAt: historyLastUpdatedAt,
    reload: reloadHistory,
  } = useBinanceTestnetOrderHistory({
    symbol: effectiveChartSymbol,
    enabled: realtimeOrdersEnabled,
    limit: 50,
  });

  const strategyHighlights = useMemo(() => {
    const normalizedSymbol = normalizeText(effectiveChartSymbol);
    const normalizedTimeframe = normalizeText(effectiveChartTimeframe);

    const runItems = stageTests
      .filter((item) => {
        const itemSymbol = normalizeText(item.last_run?.symbol);
        const itemTimeframe = normalizeText(item.last_run?.timeframe);

        return (
          itemSymbol === normalizedSymbol &&
          itemTimeframe === normalizedTimeframe
        );
      })
      .map((item) => ({
        id: item.strategy_key,
        label: item.strategy_name || item.strategy_key,
        score: Number(item.hit_rate ?? 0),
      }));

    const contextualItems = marketStrategyCards.map((item) => ({
      id: item.id,
      label: item.title,
      score: Number(item.score ?? 0),
    }));

    const mergedMap = new Map<
      string,
      {
        id: string;
        label: string;
        score: number;
      }
    >();

    [...runItems, ...contextualItems].forEach((item) => {
      if (!Number.isFinite(item.score)) return;
      if (item.score < CHART_STRATEGY_HIGHLIGHT_MIN_SCORE) return;

      const existing = mergedMap.get(item.id);

      if (!existing || item.score > existing.score) {
        mergedMap.set(item.id, item);
      }
    });

    return Array.from(mergedMap.values())
      .sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }

        return a.label.localeCompare(b.label, "pt-PT");
      })
      .slice(0, 5);
  }, [
    stageTests,
    effectiveChartSymbol,
    effectiveChartTimeframe,
    marketStrategyCards,
  ]);

  const hasContextualOverlayCandidate = useMemo(() => {
    return marketStrategyCards.some(
      (item) =>
        Number.isFinite(item.score) &&
        item.score >= CHART_STRATEGY_HIGHLIGHT_MIN_SCORE,
    );
  }, [marketStrategyCards]);

  const loadingCandles = useMemo(() => {
    if (!isMarketSelectionComplete) return false;
    if (candles.length > 0) return false;

    return (
      loadingCandlesFromHttp ||
      wsStatus === "connecting" ||
      wsStatus === "connected" ||
      wsStatus === "subscribed"
    );
  }, [
    isMarketSelectionComplete,
    candles.length,
    loadingCandlesFromHttp,
    wsStatus,
  ]);

  const candlesError = useMemo(() => {
    if (!isMarketSelectionComplete) return "";

    if (candlesErrorFromHttp) {
      return candlesErrorFromHttp;
    }

    if (providerErrorMessage) {
      return providerErrorMessage;
    }

    if (
      !loadingCandles &&
      hasLoadedInitialCandles &&
      candles.length === 0 &&
      lastWsEvent === "initial_candles"
    ) {
      return "Nenhum candle foi devolvido para esta seleÃ§Ã£o.";
    }

    if (wsStatus === "error") {
      return "Erro na ligaÃ§Ã£o websocket do grÃ¡fico.";
    }

    return "";
  }, [
    isMarketSelectionComplete,
    candlesErrorFromHttp,
    providerErrorMessage,
    loadingCandles,
    hasLoadedInitialCandles,
    candles.length,
    lastWsEvent,
    wsStatus,
  ]);

  const { series: indicatorSeries, activeLabels: activeIndicatorLabels } =
    useChartIndicators({
      candles,
      settings,
    });

  const [labStrategy, setLabStrategy] = useState(readStoredLabStrategy);
  const [pickedTradeId, setPickedTradeId] = useState<number | null>(null);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAB_STRATEGY_STORAGE_KEY, labStrategy);
    } catch {
      // Ignora erros de localStorage
    }
  }, [labStrategy]);

  const { data: labOptions } = useLabQuery<LabOptions>(labPath("/options"));
  const {
    data: labLiveData,
    error: labLiveError,
    fresh: labLiveFresh,
  } = useLabQuery<LabLive>(
    effectiveChartSymbol && effectiveChartTimeframe
      ? labPath("/live", {
          symbol: effectiveChartSymbol,
          timeframe: effectiveChartTimeframe,
          strategy: labStrategy,
        })
      : null,
    LAB_REFRESH_MS,
  );
  // Nunca mostra operações de outro ativo enquanto o pedido novo carrega.
  const labLive = labLiveFresh ? labLiveData : null;

  const labLayer = useMemo(() => {
    const trades = labLive?.trades ?? [];
    const picked = trades.find((item) => item.id === pickedTradeId);
    return {
      trades,
      focusId: (picked ?? trades[trades.length - 1])?.id ?? null,
      showDetails,
    };
  }, [labLive, pickedTradeId, showDetails]);

  const { chartContainerRef, chartSize, chartData, chartProjector } =
    useCandlestickChart({
      candles,
      indicatorSeries,
      seriesKey: `${effectiveChartSymbol}|${effectiveChartTimeframe}`,
      labLayer,
      pickedTradeId,
      trackView: showDetails,
    });

  const { feedDiagnostics, overlays } = useChartDerivedData({
    candles,
    coverageMeta,
    runDetails,
    selectedCaseId,
    chartSize,
    chartProjector,
    effectiveChartSymbol,
    effectiveChartTimeframe,
    lastCandleTick,
    marketStrategyCards,
  });

  const runStrategyKey = runDetails?.run?.strategy_key ?? "";

  const selectedStrategySupportsOverlays = useMemo(() => {
    if (!selectedChartStrategy) return false;
    return selectedChartStrategy.supports_chart_overlays !== false;
  }, [selectedChartStrategy]);

  const showStrategyOverlays = useMemo(() => {
    if (hasContextualOverlayCandidate) {
      return true;
    }

    if (!effectiveSelectedChartStrategyKey) return false;
    if (!runStrategyKey) return false;
    if (!selectedStrategySupportsOverlays) return false;

    return effectiveSelectedChartStrategyKey === runStrategyKey;
  }, [
    hasContextualOverlayCandidate,
    effectiveSelectedChartStrategyKey,
    runStrategyKey,
    selectedStrategySupportsOverlays,
  ]);

  const selectedStrategyNotice = useMemo(() => {
    if (!selectedChartStrategy) {
      return null;
    }

    return {
      name: selectedChartStrategy.name,
      key: selectedChartStrategy.key,
      supportsOverlays: selectedChartStrategy.supports_chart_overlays !== false,
    };
  }, [selectedChartStrategy]);

  const showSelectedStrategyNotice = Boolean(
    selectedStrategyNotice && !showStrategyOverlays,
  );

  const sidebarCardStyle: CSSProperties = {
    border: "1px solid #dbe2ea",
    borderRadius: 14,
    padding: 14,
    background: "#ffffff",
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
  };

  const mainCardStyle: CSSProperties = {
    border: "1px solid #dbe2ea",
    borderRadius: 16,
    padding: 20,
    background: "#ffffff",
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
  };

  const sectionTitleStyle: CSSProperties = {
    marginTop: 0,
    marginBottom: 16,
    fontSize: 18,
    fontWeight: 700,
    color: "#0f172a",
  };

  const debugGridStyle: CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: 12,
    fontSize: 14,
    color: "#334155",
  };

  const debugItemStyle: CSSProperties = {
    border: "1px solid #e2e8f0",
    borderRadius: 12,
    padding: 12,
    background: "#f8fafc",
  };

  return (
    <AppShell
      sectionLabel="Dashboard"
      activePath="/"
      sidebarWidth={300}
      mainPadding={0}
      sidebarBody={
        <div style={{ display: "grid", gap: 16 }}>
          <MarketFiltersCard
            sidebarCardStyle={sidebarCardStyle}
            loadingProviders={loadingProviders}
            providersError={providersError}
            providers={providers}
            selectedProvider={selectedProvider}
            setSelectedProvider={setSelectedProvider}
            backendSelectedProvider={backendSelectedProvider}
            loadingMarketTypes={loadingMarketTypes}
            loadingCatalogs={loadingCatalogs}
            loadingSymbols={loadingSymbols}
            loadingStrategies={loadingStrategies}
            marketTypesError={marketTypesError}
            catalogsError={catalogsError}
            symbolsError={symbolsError}
            strategiesError={strategiesError}
            marketTypes={marketTypes}
            selectedMarketType={selectedMarketType}
            setSelectedMarketType={setSelectedMarketType}
            availableCatalogs={availableCatalogs}
            selectedCatalog={selectedCatalog}
            setSelectedCatalog={setSelectedCatalog}
            catalogSymbols={catalogSymbols}
            selectedSymbol={selectedSymbol}
            setSelectedSymbol={setSelectedSymbol}
            selectedTimeframe={effectiveSelectedTimeframe}
            setSelectedTimeframe={setSelectedTimeframe}
            timeframeOptions={timeframeOptions}
            selectedMarketTypeLabel={selectedMarketTypeLabel}
            selectedCatalogLabel={selectedCatalogLabel}
            selectedSymbolData={selectedSymbolData}
          />

          <ApiStatusCard
            sidebarCardStyle={sidebarCardStyle}
            loadingHealth={loadingHealth}
            healthError={healthError}
            health={health}
            wsStatus={wsStatus}
            lastWsEvent={lastWsEvent}
            lastWsCloseCode={lastWsCloseCode}
            lastWsCloseReason={lastWsCloseReason}
            providerErrorMessage={providerErrorMessage || candlesErrorFromHttp}
            hasLoadedInitialCandles={hasLoadedInitialCandles}
            candles={candles}
            lastProviderUpdateLog={lastProviderUpdateLog}
            lastProviderUpdateAt={lastProviderUpdateAt}
            lastProviderReceivedAt={lastProviderReceivedAt}
            lastProviderUpdateEvent={lastProviderUpdateEvent}
            lastProviderUpdateStatus={lastProviderUpdateStatus}
          />
        </div>
      }
    >
      <div
        style={{
          width: "100%",
          maxWidth: "none",
          margin: 0,
          padding: 16,
          boxSizing: "border-box",
          display: "grid",
          gap: 18,
        }}
      >
        <CandlesChartCard
          mainCardStyle={mainCardStyle}
          chartContainerRef={chartContainerRef}
          loadingCandles={loadingCandles}
          candlesError={candlesError}
          chartData={chartData}
          candles={candles}
          overlays={overlays}
          strategyHighlights={strategyHighlights}
          strategyHighlightMinScore={CHART_STRATEGY_HIGHLIGHT_MIN_SCORE}
          selectedMarketTypeLabel={selectedMarketTypeLabel}
          selectedCatalogLabel={selectedCatalogLabel}
          effectiveChartSymbol={effectiveChartSymbol}
          effectiveChartTimeframe={effectiveChartTimeframe}
          selectedSymbolData={selectedSymbolData}
          wsStatus={wsStatus}
          lastWsEvent={lastWsEvent}
          heartbeatCount={heartbeatCount}
          heartbeatMessage={heartbeatMessage}
          candlesRefreshCount={candlesRefreshCount}
          candlesRefreshReason={candlesRefreshReason}
          liveStrategyStates={liveStrategyStates}
          lastCandleTick={lastCandleTick}
          indicatorSettings={settings}
          showStrategyOverlays={showStrategyOverlays}
          showDetails={showDetails}
          onToggleDetails={() => setShowDetails((previous) => !previous)}
          onSetIndicatorEnabled={setIndicatorEnabled}
          onSetBollingerPeriod={setBollingerPeriod}
          onSetBollingerStdDev={setBollingerStdDev}
          activeIndicatorLabels={activeIndicatorLabels}
          feedDiagnostics={feedDiagnostics}
        >
          <PaperTradesCard
            cardStyle={mainCardStyle}
            symbol={effectiveChartSymbol}
            timeframe={effectiveChartTimeframe}
            livePrice={getCurrentPrice(candles, lastCandleTick)}
          />
          <LabLiveCard
            live={labLive}
            error={labLiveError}
            symbol={effectiveChartSymbol}
            timeframe={effectiveChartTimeframe}
            strategies={labOptions?.strategies ?? []}
            strategy={labStrategy}
            onStrategy={(key) => {
              setLabStrategy(key);
              setPickedTradeId(null);
            }}
            focusId={labLayer.focusId}
            onFocus={setPickedTradeId}
          />
        </CandlesChartCard>

        <RunHistoryCard
          sidebarCardStyle={mainCardStyle}
          runSearch={runSearch}
          setRunSearch={setRunSearch}
          loadingRuns={loadingRuns}
          runsError={runsError}
          actionError={actionError}
          filteredStageTests={filteredStageTests}
          selectedRunId={selectedRunId}
          onClearRuns={clearRuns}
          isClearingRuns={isClearingRuns}
          isCreatingRuns={isCreatingRuns}
          lastExecutionLog={lastExecutionLog}
          lastExecutionStatus={lastExecutionStatus}
          runningStrategyKey={runningStrategyKey}
          selectedSymbol={effectiveChartSymbol}
          selectedTimeframe={effectiveChartTimeframe}
          onRunStageTest={runStageTestByStrategy}
        />

        {showSelectedStrategyNotice && selectedStrategyNotice && (
          <div
            style={{
              ...mainCardStyle,
              paddingTop: 14,
              paddingBottom: 14,
              color: "#475569",
              fontSize: 14,
              lineHeight: 1.6,
            }}
          >
            <strong>EstratÃ©gia selecionada para o grÃ¡fico:</strong>{" "}
            {selectedStrategyNotice.name} ({selectedStrategyNotice.key})
            <br />
            <strong>Run selecionado:</strong>{" "}
            {runStrategyKey ? runStrategyKey : "sem strategy_key"}
            <br />
            <strong>Overlays desta estratÃ©gia:</strong>{" "}
            {selectedStrategyNotice.supportsOverlays
              ? "suportados"
              : "nÃ£o suportados"}
            <br />
            {selectedStrategyNotice.supportsOverlays
              ? "Os overlays estratÃ©gicos sÃ³ aparecem quando a estratÃ©gia escolhida no storage coincide com a estratÃ©gia do run selecionado."
              : "Esta estratÃ©gia continua referenciada apenas para visualizaÃ§Ã£o de overlays, mas o contrato devolvido pelo backend indica que nÃ£o hÃ¡ overlays estratÃ©gicos para desenhar no grÃ¡fico."}
          </div>
        )}

        <RunSummaryCard
          mainCardStyle={mainCardStyle}
          selectedRunId={selectedRunId}
          loadingRunDetails={loadingRunDetails}
          runDetailsError={runDetailsError}
          runDetails={runDetails}
          wsStatus={wsStatus}
          lastWsEvent={lastWsEvent}
          heartbeatCount={heartbeatCount}
          heartbeatMessage={heartbeatMessage}
          candlesRefreshCount={candlesRefreshCount}
          candlesRefreshReason={candlesRefreshReason}
          lastCandleTick={lastCandleTick}
        />

        <RealtimeOrdersCard
          mainCardStyle={mainCardStyle}
          orders={realtimeOrders}
          autoOrderEnabled={realtimeOrdersEnabled}
          minScore={realtimeOrdersMinScore}
          quoteOrderQty={realtimeOrdersQuoteQty}
          blockedReason={realtimeOrdersBlockedReason}
          selectedSymbol={effectiveChartSymbol}
          selectedTimeframe={effectiveChartTimeframe}
          historyLoading={historyLoading}
          historyError={historyError}
          historyItems={historyItems}
          historyLastUpdatedAt={historyLastUpdatedAt}
          onReloadHistory={() => {
            void reloadHistory();
          }}
          onClearOrders={clearRealtimeOrders}
        />

        <ChartDiagnosticsCard
          mainCardStyle={mainCardStyle}
          sectionTitleStyle={sectionTitleStyle}
          debugGridStyle={debugGridStyle}
          debugItemStyle={debugItemStyle}
          feedDiagnostics={feedDiagnostics}
        />

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: 18,
          }}
        >
          <SelectedCaseCard
            mainCardStyle={mainCardStyle}
            sectionTitleStyle={sectionTitleStyle}
            runDetails={runDetails}
            selectedCaseId={selectedCaseId}
          />

          <RunMetricsCard
            mainCardStyle={mainCardStyle}
            sectionTitleStyle={sectionTitleStyle}
            runDetails={runDetails}
          />
        </div>

        <RunCasesCard
          mainCardStyle={mainCardStyle}
          sectionTitleStyle={sectionTitleStyle}
          runDetails={runDetails}
          selectedCaseId={selectedCaseId}
          setSelectedCaseId={setSelectedCaseId}
        />

        <StrategiesCard
          mainCardStyle={mainCardStyle}
          sectionTitleStyle={sectionTitleStyle}
          strategies={strategies}
          loadingStrategies={loadingStrategies}
          strategiesError={strategiesError}
        />
      </div>
    </AppShell>
  );
}
