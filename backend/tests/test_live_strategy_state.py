from datetime import datetime, timedelta
from decimal import Decimal

from app.models.domain.candle import Candle
from app.models.domain.strategy_config import StrategyConfig
from app.services.live_strategy_state import build_state_payload, evaluate_live_states
from app.strategies.live_state import bollinger_reentry_state

BASE = datetime(2026, 1, 1)
STEP = timedelta(minutes=5)


def _candle(index: int, close: str) -> Candle:
    open_time = BASE + STEP * index
    value = Decimal(close)
    return Candle(
        symbol="BTCUSDT",
        timeframe="5m",
        open_time=open_time,
        close_time=open_time + STEP,
        open=value,
        high=value,
        low=value,
        close=value,
    )


def _flat_series(count: int = 30) -> list[Candle]:
    # Alternating 99/101 gives middle 100 and stddev 1, so bands are 98 / 102.
    return [_candle(i, "99" if i % 2 == 0 else "101") for i in range(count)]


def _config() -> StrategyConfig:
    return StrategyConfig(strategy_key="ff_fd", name="t", timeframe="5m", parameters={})


def test_armed_short_when_last_close_outside_and_current_still_outside():
    candles = _flat_series()
    candles.append(_candle(30, "103"))  # closed above upper band
    candles.append(_candle(31, "103"))  # still above
    state = bollinger_reentry_state("ff_fd", candles, _config(), forming=False)
    assert state.state == "armed"
    assert state.direction == "short"
    assert state.provisional is False


def test_confirmed_short_when_price_returns_inside():
    candles = _flat_series()
    candles.append(_candle(30, "103"))
    candles.append(_candle(31, "100"))
    state = bollinger_reentry_state("ff_fd", candles, _config(), forming=False)
    assert state.state == "confirmed"
    assert state.direction == "short"
    assert state.provisional is False


def test_forming_bar_back_inside_is_provisional_confirmation():
    candles = _flat_series()
    candles.append(_candle(30, "103"))
    candles.append(_candle(31, "100"))
    state = bollinger_reentry_state("ff_fd", candles, _config(), forming=True)
    assert state.state == "confirmed"
    assert state.provisional is True


def test_long_side_mirrors_short():
    candles = _flat_series()
    candles.append(_candle(30, "97"))  # closed below lower band
    candles.append(_candle(31, "100"))  # back inside
    state = bollinger_reentry_state("bollinger_reversal", candles, _config(), forming=False)
    assert state.state == "confirmed"
    assert state.direction == "long"


def test_no_excursion_is_idle():
    candles = _flat_series()
    candles.append(_candle(30, "100"))
    candles.append(_candle(31, "101"))
    state = bollinger_reentry_state("ff_fd", candles, _config(), forming=True)
    assert state.state == "idle"
    assert state.reason == "no_band_excursion"


def test_not_enough_candles_is_idle():
    state = bollinger_reentry_state("ff_fd", _flat_series(5), _config(), forming=True)
    assert state.state == "idle"
    assert state.reason == "not_enough_candles"


def test_forming_bar_can_revert_to_armed_when_it_moves_back_outside():
    candles = _flat_series()
    candles.append(_candle(30, "103"))
    forming_inside = candles + [_candle(31, "100")]
    forming_outside = candles + [_candle(31, "103")]
    assert bollinger_reentry_state("ff_fd", forming_inside, _config(), forming=True).state == "confirmed"
    assert bollinger_reentry_state("ff_fd", forming_outside, _config(), forming=True).state == "armed"


def test_evaluate_live_states_returns_both_strategies():
    states = evaluate_live_states(_flat_series(), "5m", forming=True)
    keys = {item["strategy_key"] for item in states}
    assert keys == {"bollinger_reversal", "ff_fd"}


def test_payload_uses_tick_as_forming_bar_and_drops_duplicate_closed_bar():
    closed = _flat_series()
    closed.append(_candle(30, "103"))  # last closed bar: above upper band
    tick = {
        "symbol": "BTCUSDT",
        "open_time": (BASE + STEP * 31).isoformat(),
        "open": 103.0,
        "high": 103.0,
        "low": 103.0,
        "close": 103.0,
        "volume": 0,
    }
    # A stale copy of the forming bar in the closed list must be ignored.
    closed.append(_candle(31, "50"))
    payload = build_state_payload(
        symbol="BTCUSDT",
        timeframe="5m",
        provider="mock",
        closed_candles=closed,
        tick=tick,
        timedelta_=STEP,
    )
    assert payload["forming_open_time"] == (BASE + STEP * 31).isoformat()
    ff = next(s for s in payload["states"] if s["strategy_key"] == "ff_fd")
    assert ff["state"] == "armed"
    assert ff["provisional"] is True
