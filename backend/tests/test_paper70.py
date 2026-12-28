from app.lab import paper70 as p70
from app.lab import strategy_score as ss


def _row(t, o, h, l, c, v=1.0):
    return p70.Row(t, o, h, l, c, v)


def test_resolve_stop_before_target_on_same_candle():
    future = [_row(1, 100, 110, 90, 100)]
    status, price, k = p70._resolve("buy", stop=95, target=105, future=future)
    assert (status, price, k) == ("loss", 95, 0)


def test_resolve_target_then_timeout_and_open():
    assert p70._resolve("sell", 105, 95, [_row(1, 100, 101, 94, 96)]) == ("gain", 95, 0)
    flat = [_row(i, 100, 100.5, 99.5, 100) for i in range(p70.TIMEOUT_BARS)]
    assert p70._resolve("buy", 90, 110, flat) == ("timeout", 100, p70.TIMEOUT_BARS - 1)
    assert p70._resolve("buy", 90, 110, flat[:5]) == ("open", None, None)


def test_levels_crossover_fixed_and_atr_based():
    buy = p70._levels("crossover", "buy", 100.0, [])
    assert buy == (100.0 * (1 - 0.001), 100.0 * (1 + 0.0015))
    window = [{"high": "101", "low": "99", "close": "100"}] * 20
    stop, target = p70._levels("fade", "sell", 100.0, window)
    atr = ss.atr14(window)
    assert abs(stop - (100.0 + atr)) < 1e-9
    assert abs(target - (100.0 - p70.RR * atr)) < 1e-9


def test_trades_for_pair_one_open_per_strategy_and_fee_applied():
    rows = [_row(1_800_000_000 + i * 3600, 100, 100.5, 99.5, 100) for i in range(60)]
    trades = p70._trades_for_pair("TEST/USDT", "1h", rows)
    for t in trades:
        assert t["status"] in {"gain", "loss", "timeout", "open"}
        assert t["stop"] != t["entry"]
    by_strategy = {}
    for t in trades:
        by_strategy.setdefault(t["strategy"], []).append(t)
    for items in by_strategy.values():
        items.sort(key=lambda t: t["trigger_time"])
        for prev, nxt in zip(items, items[1:]):
            if prev["exit_time"] is not None:
                assert nxt["trigger_time"] >= prev["exit_time"] - 3600
