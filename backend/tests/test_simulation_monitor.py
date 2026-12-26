from datetime import datetime, timedelta

from app.services.simulation_monitor import (
    OUTCOME_ALVO,
    OUTCOME_STOP,
    OUTCOME_TIMEOUT,
    SimCandle,
    SimState,
    advance,
    r_multiple,
    validate_levels,
)

BASE = datetime(2026, 1, 1)
STEP = timedelta(minutes=5)


def _c(index: int, high: float, low: float, close: float) -> SimCandle:
    open_time = BASE + STEP * index
    return SimCandle(
        open_time=open_time,
        close_time=open_time + STEP,
        high=high,
        low=low,
        close=close,
    )


def _buy(timeout_bars: int = 20) -> SimState:
    return SimState(side="buy", entry=100.0, stop=95.0, target=110.0, timeout_bars=timeout_bars)


def _sell(timeout_bars: int = 20) -> SimState:
    return SimState(side="sell", entry=100.0, stop=105.0, target=90.0, timeout_bars=timeout_bars)


def test_buy_hits_target():
    state = advance(_buy(), [_c(0, 102, 99, 101), _c(1, 111, 100, 109)])

    assert state.outcome == OUTCOME_ALVO
    assert state.close_price == 110.0
    assert state.bars == 2
    assert state.mfe == 11.0
    assert state.mae == 1.0


def test_buy_hits_stop():
    state = advance(_buy(), [_c(0, 101, 94, 96)])

    assert state.outcome == OUTCOME_STOP
    assert state.close_price == 95.0


def test_same_candle_tie_goes_to_stop():
    state = advance(_buy(), [_c(0, 112, 94, 100)])

    assert state.outcome == OUTCOME_STOP
    assert state.close_price == 95.0


def test_sell_hits_target_and_stop_side():
    won = advance(_sell(), [_c(0, 101, 89, 90)])
    lost = advance(_sell(), [_c(0, 106, 99, 104)])

    assert won.outcome == OUTCOME_ALVO
    assert won.close_price == 90.0
    assert lost.outcome == OUTCOME_STOP
    assert lost.close_price == 105.0


def test_timeout_closes_on_last_close_after_n_bars():
    candles = [_c(i, 101, 99, 100.5) for i in range(3)]
    state = advance(_buy(timeout_bars=3), candles)

    assert state.outcome == OUTCOME_TIMEOUT
    assert state.bars == 3
    assert state.close_price == 100.5


def test_open_session_stays_open_without_hit():
    state = advance(_buy(), [_c(0, 102, 99, 101)])

    assert state.outcome is None
    assert state.close_price is None


def test_advance_ignores_candles_after_close():
    state = advance(_buy(), [_c(0, 111, 100, 109), _c(1, 120, 80, 100)])

    assert state.outcome == OUTCOME_ALVO
    assert state.bars == 1


def test_r_multiple_for_win_and_loss():
    won = advance(_buy(), [_c(0, 111, 100, 109)])
    lost = advance(_sell(), [_c(0, 106, 99, 104)])

    assert r_multiple(won) == 2.0
    assert r_multiple(lost) == -1.0


def test_r_multiple_none_while_open():
    assert r_multiple(advance(_buy(), [_c(0, 102, 99, 101)])) is None


def test_validate_levels_rejects_wrong_order():
    assert validate_levels("buy", 100, 95, 110) is None
    assert validate_levels("buy", 100, 105, 110) is not None
    assert validate_levels("sell", 100, 105, 90) is None
    assert validate_levels("sell", 100, 95, 90) is not None
    assert validate_levels("hold", 100, 95, 110) is not None
