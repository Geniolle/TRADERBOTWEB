"""Live (in-progress) state of Bollinger re-entry setups.

A setup goes through three states as bars print:
- idle: no band excursion on the previous bar.
- armed: the previous bar closed outside a band and the current bar still is.
- confirmed: the previous bar closed outside a band and the current bar closed back inside.

When the current bar is still forming, ``confirmed`` is provisional: the bar can
still move back outside before it closes.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.indicators.bollinger import bollinger_bands
from app.models.domain.candle import Candle
from app.models.domain.strategy_config import StrategyConfig


class LiveStrategyState(BaseModel):
    strategy_key: str
    state: Literal["idle", "armed", "confirmed"] = "idle"
    direction: Literal["long", "short"] | None = None
    provisional: bool = False
    reason: str
    metadata: dict = Field(default_factory=dict)


def bollinger_reentry_state(
    strategy_key: str,
    candles: list[Candle],
    config: StrategyConfig,
    *,
    forming: bool,
) -> LiveStrategyState:
    period = int(config.parameters.get("bollinger_period", 20))
    stddev = Decimal(str(config.parameters.get("bollinger_stddev", 2)))

    if len(candles) < period + 1:
        return LiveStrategyState(
            strategy_key=strategy_key,
            reason="not_enough_candles",
        )

    tail = candles[-(period + 2):]
    previous_candle = tail[-2]
    current_candle = tail[-1]

    previous_bands = bollinger_bands(
        values=[candle.close for candle in tail[-period - 1:-1]],
        period=period,
        stddev_multiplier=stddev,
    )
    current_bands = bollinger_bands(
        values=[candle.close for candle in tail[-period:]],
        period=period,
        stddev_multiplier=stddev,
    )
    if previous_bands is None or current_bands is None:
        return LiveStrategyState(strategy_key=strategy_key, reason="indicators_not_ready")

    previous_lower, _, previous_upper = previous_bands
    current_lower, middle, current_upper = current_bands

    metadata = {
        "target_middle_band": str(middle),
        "previous_close": str(previous_candle.close),
        "current_close": str(current_candle.close),
    }

    if previous_candle.close > previous_upper:
        direction = "short"
        inside = current_candle.close < current_upper
    elif previous_candle.close < previous_lower:
        direction = "long"
        inside = current_candle.close > current_lower
    else:
        return LiveStrategyState(
            strategy_key=strategy_key,
            reason="no_band_excursion",
            metadata=metadata,
        )

    if inside:
        return LiveStrategyState(
            strategy_key=strategy_key,
            state="confirmed",
            direction=direction,
            provisional=forming,
            reason=f"bb_reentry_{direction}_confirmed",
            metadata=metadata,
        )

    return LiveStrategyState(
        strategy_key=strategy_key,
        state="armed",
        direction=direction,
        provisional=forming,
        reason=f"closed_outside_{direction}_waiting_reentry",
        metadata=metadata,
    )
