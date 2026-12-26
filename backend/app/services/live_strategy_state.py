"""Builds the live strategy-state payload sent over the realtime websocket."""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from typing import Any

from app.models.domain.candle import Candle
from app.models.domain.strategy_config import StrategyConfig
from app.registry.strategy_registry import StrategyRegistry, build_strategy_registry

LIVE_STATE_STRATEGY_KEYS = ("bollinger_reversal", "ff_fd")
LIVE_STATE_WINDOW = 60


@lru_cache(maxsize=1)
def _registry() -> StrategyRegistry:
    return build_strategy_registry()


def candle_from_dict(row: dict[str, Any]) -> Candle:
    return Candle(
        symbol=row["symbol"],
        timeframe=row["timeframe"],
        open_time=datetime.fromisoformat(row["open_time"]),
        close_time=datetime.fromisoformat(row["close_time"]),
        open=Decimal(str(row["open"])),
        high=Decimal(str(row["high"])),
        low=Decimal(str(row["low"])),
        close=Decimal(str(row["close"])),
        volume=Decimal(str(row.get("volume", "0"))),
        source=row.get("source"),
    )


def candle_from_tick(tick: dict[str, Any], timeframe: str, timedelta_: timedelta) -> Candle:
    open_time = datetime.fromisoformat(tick["open_time"])
    return Candle(
        symbol=tick["symbol"],
        timeframe=timeframe,
        open_time=open_time,
        close_time=open_time + timedelta_,
        open=Decimal(str(tick["open"])),
        high=Decimal(str(tick["high"])),
        low=Decimal(str(tick["low"])),
        close=Decimal(str(tick["close"])),
        volume=Decimal(str(tick.get("volume", 0))),
        source=tick.get("source"),
    )


def evaluate_live_states(
    candles: list[Candle],
    timeframe: str,
    *,
    forming: bool,
) -> list[dict[str, Any]]:
    registry = _registry()
    results: list[dict[str, Any]] = []

    for key in LIVE_STATE_STRATEGY_KEYS:
        if not registry.has(key):
            continue
        config = StrategyConfig(
            id="live",
            strategy_key=key,
            name=f"live::{key}",
            timeframe=timeframe,
            parameters={},
            enabled=True,
        )
        state = registry.get(key).evaluate_state(candles, config, forming=forming)
        results.append(state.model_dump(mode="json"))

    return results


def build_state_payload(
    *,
    symbol: str,
    timeframe: str,
    provider: str,
    closed_candles: list[Candle],
    tick: dict[str, Any] | None,
    timedelta_: timedelta,
) -> dict[str, Any]:
    """State payload for the forming bar (tick) or, without a tick, the last closed bar."""
    if tick is None:
        window = closed_candles[-LIVE_STATE_WINDOW:]
        states = evaluate_live_states(window, timeframe, forming=False)
        forming_open_time = None
    else:
        forming = candle_from_tick(tick, timeframe, timedelta_)
        closed = [c for c in closed_candles if c.open_time < forming.open_time]
        window = (closed + [forming])[-LIVE_STATE_WINDOW:]
        states = evaluate_live_states(window, timeframe, forming=True)
        forming_open_time = forming.open_time.isoformat()

    return {
        "symbol": symbol,
        "timeframe": timeframe,
        "provider": provider,
        "forming_open_time": forming_open_time,
        "states": states,
    }
