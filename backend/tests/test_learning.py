from app.lab import learning as lr
from app.lab import paper70 as p70
from app.lab import strategy_score as ss


def _row(t, o, h, l, c, v=1.0):
    return p70.Row(t, o, h, l, c, v)


def _dicts(rows):
    return [p70._as_dict(r) for r in rows]


def test_bars_for_trade_record_entry_bar_and_path_until_exit():
    rows = [_row(1_800_000_000 + i * 3600, 100, 100.5, 99.5, 100) for i in range(6)]
    rows[2] = _row(rows[2].open_time, 100, 102, 99.8, 101)
    rows[3] = _row(rows[3].open_time, 101, 104, 100, 103)
    index_of = {r.open_time: i for i, r in enumerate(rows)}
    trade = {
        "symbol": "TEST/USDT", "timeframe": "1h", "strategy": "pullback",
        "trigger_time": rows[1].open_time, "side": "buy",
        "entry": 100.0, "stop": 99.0, "target": 101.5,
        "status": "gain", "exit_time": rows[3].open_time + 3600,
    }
    bars = lr._bars_for_trade(trade, rows, _dicts(rows), index_of, 3600)

    assert [b["bar_index"] for b in bars] == [0, 1, 2]
    assert bars[0]["bar_time"] == rows[1].open_time
    assert bars[1]["r_close"] == 1.0
    assert bars[2]["mfe_r"] == 4.0
    assert bars[2]["mae_r"] == -0.5  # menor mínima do caminho: 99.5 na vela de gatilho


def test_features_only_use_closed_window():
    rows = [_row(1_800_000_000 + i * 3600, 100 + i, 101 + i, 99 + i, 100 + i, 10.0) for i in range(60)]
    window = _dicts(rows)[:30]
    feats = lr._features(window)
    assert feats["rsi14"] is not None
    assert feats["ema9_above_ema21"] == 1
    assert feats["close_above_ema200"] is None
    assert feats["vol_ratio"] == 1.0


def test_report_mean_ignores_missing():
    assert lr._mean([1.0, None, 3.0]) == 2.0
    assert lr._mean([None]) is None
