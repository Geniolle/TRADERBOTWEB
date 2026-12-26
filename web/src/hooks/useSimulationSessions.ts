// web/src/hooks/useSimulationSessions.ts

import { useCallback, useEffect, useRef, useState } from "react";

import { API_HTTP_BASE_URL } from "../constants/config";
import type { PullbackSignal } from "./useChartDerivedData";

export type SimulationSession = {
  id: string;
  strategy_key: string;
  symbol: string;
  timeframe: string;
  side: "buy" | "sell";
  score: number;
  trigger_open_time: string;
  entry_price: number;
  stop_price: number;
  target_price: number;
  timeout_bars: number;
  status: "open" | "closed";
  outcome: "ALVO" | "STOP" | "TIMEOUT" | null;
  bars: number;
  close_time: string | null;
  close_price: number | null;
  mfe: number;
  mae: number;
  r_multiple: number | null;
  created_at: string;
  updated_at: string;
};

const SESSIONS_URL = `${API_HTTP_BASE_URL}/simulation-sessions`;
const REFRESH_INTERVAL_MS = 30_000;

export function useSimulationSessions(signal: PullbackSignal | null) {
  const [sessions, setSessions] = useState<SimulationSession[]>([]);
  const postedKeys = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    const response = await fetch(SESSIONS_URL);
    if (response.ok) {
      setSessions((await response.json()) as SimulationSession[]);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const response = await fetch(SESSIONS_URL);
      if (active && response.ok) {
        setSessions((await response.json()) as SimulationSession[]);
      }
    };

    load().catch(() => undefined);
    const timer = window.setInterval(() => {
      load().catch(() => undefined);
    }, REFRESH_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (signal === null || postedKeys.current.has(signal.key)) return;
    postedKeys.current.add(signal.key);

    fetch(SESSIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        strategy_key: signal.strategyKey,
        symbol: signal.symbol,
        timeframe: signal.timeframe,
        side: signal.side,
        score: signal.score,
        trigger_open_time: signal.triggerOpenTime,
        entry_price: signal.entry,
        stop_price: signal.stop,
        target_price: signal.target,
        context: signal.context,
      }),
    })
      .then(() => refresh())
      .catch(() => {
        postedKeys.current.delete(signal.key);
      });
  }, [signal, refresh]);

  return { sessions, refresh };
}
