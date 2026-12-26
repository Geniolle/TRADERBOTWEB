import random

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.v1.endpoints.lab import router
from app.lab import analysis, service, sync
from app.lab.engine import simulate, simulate_all
from app.lab.indicators import Candles, Market
from app.lab.setups import Params, Setup, STRATEGIES
from app.models.domain.candle import Candle
from app.storage.database import Base
from app.storage.models import LabCandleModel

FREE = Params(fee_percent=0)


def _random_rows(size: int, seed: int = 7) -> list[tuple]:
    rng = random.Random(seed)
    price, rows = 100.0, []
    for i in range(size):
        close = price * (1 + rng.gauss(0, 0.002))
        high = max(price, close) * (1 + abs(rng.gauss(0, 0.0008)))
        low = min(price, close) * (1 - abs(rng.gauss(0, 0.0008)))
        rows.append((1_700_000_100 + i * 300, price, high, low, close, rng.uniform(1, 10)))
        price = close
    return rows


def _market(*bars: tuple[float, float, float, float]) -> Market:
    return Market(Candles.from_rows([(i * 300, *bar, 1.0) for i, bar in enumerate(bars)]))


GATILHO = (100, 120, 80, 100)  # toca tudo: não pode influenciar o resultado
BUY = Setup(0, 1, "limit", 100, 90, 115)


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_future_candles_never_change_a_finished_trade(strategy):
    rows = _random_rows(3000)
    full = simulate_all(Market(Candles.from_rows(rows)), strategy, Params())
    part = simulate_all(Market(Candles.from_rows(rows[:2000])), strategy, Params())
    assert [trade.setup for trade in full[: len(part)]] == [trade.setup for trade in part]
    finished = [(a, b) for a, b in zip(full, part) if b.exit_index is not None]
    assert len(finished) > 5
    assert all(a == b for a, b in finished)


def test_trigger_candle_never_decides_the_result():
    trade = simulate(_market(GATILHO, (104, 106, 103, 105)), BUY, FREE)
    assert trade.status == "armed" and trade.fill_index is None


def test_limit_fills_then_reaches_target():
    trade = simulate(_market(GATILHO, (104, 106, 99, 103), (103, 116, 102, 115)), BUY, FREE)
    assert (trade.status, trade.fill_index, trade.exit_index) == ("gain", 1, 2)
    assert trade.net_r == pytest.approx(1.5)


def test_target_on_fill_candle_is_not_counted_for_limit_order():
    trade = simulate(_market(GATILHO, (104, 116, 99, 103)), BUY, FREE)
    assert trade.status == "open" and trade.mfe_r == pytest.approx(0.3)


def test_stop_wins_when_both_are_hit():
    trade = simulate(_market(GATILHO, (100, 116, 89, 100)), BUY, FREE)
    assert trade.status == "loss" and trade.net_r == pytest.approx(-1)
    assert trade.ambiguous


def test_gap_through_stop_exits_at_open():
    trade = simulate(_market(GATILHO, (100, 101, 99, 100), (85, 86, 84, 85)), BUY, FREE)
    assert trade.exit_price == 85 and trade.gross_r == pytest.approx(-1.5)


def test_order_expires_and_is_cancelled_when_price_leaves_without_it():
    away = (105, 107, 104, 106)
    assert simulate(_market(GATILHO, *[away] * 6), BUY, FREE).exit_index == 5
    left = simulate(_market(GATILHO, (105, 116, 104, 112), (100, 101, 99, 100)), BUY, FREE)
    assert left.status == "not_filled" and left.fill_index is None


def test_sell_mirrors_buy_and_fee_is_charged_on_both_sides():
    sell = Setup(0, -1, "limit", 100, 110, 85)
    trade = simulate(_market(GATILHO, (96, 101, 95, 97), (97, 98, 84, 85)), sell, Params(fee_percent=0.1))
    assert trade.status == "gain"
    assert trade.gross_r == pytest.approx(1.5)
    assert trade.fee_r == pytest.approx((100 + 85) * 0.001 / 10)


def test_timeout_closes_at_market():
    trade = simulate(_market(GATILHO, *[(100, 101, 99, 100.5)] * 5), BUY, Params(timeout_bars=3, fee_percent=0))
    assert (trade.status, trade.exit_index) == ("timeout", 3)
    assert trade.net_r == pytest.approx(0.05)


def _trade(time: int, net_r: float, adx: float, fee_r: float = 0.0) -> dict:
    features = dict.fromkeys(
        ("ema200_favor", "ema200_slope", "ema_gap", "cloud_favor", "side_rsi", "macd_favor", "macd_growing",
         "volume_ratio", "vwap_favor", "volatility", "body", "panel_score"))
    features.update(adx=adx, hour=1, weekday=1, side=1)
    return {"trigger_time": time, "exit_time": time, "net_r": net_r - fee_r, "gross_r": net_r, "fee_r": fee_r,
            "ambiguous": False,
            "status": "gain" if net_r > 0 else "loss", "features": features}


def test_filter_needs_to_improve_both_periods():
    good = [_trade(i, 1.5 if i % 2 else -1, 40 if i % 2 else 10) for i in range(400)]
    rows = {row["key"]: row for row in analysis.rate_filters(good, 200, [])}
    assert rows["adx_30"]["verdict"] == "approved"
    assert rows["adx_30"]["profitable"] and not rows["adx_30"]["maybe_luck"]
    assert rows["adx_low"]["verdict"] == "rejected"
    assert rows["volume_high"]["verdict"] == "few_data"

    only_train = [_trade(i, 1.5 if (i % 2 == 1) == (i < 200) else -1, 40 if i % 2 else 10) for i in range(400)]
    rows = {row["key"]: row for row in analysis.rate_filters(only_train, 200, [])}
    assert rows["adx_30"]["verdict"] == "rejected"


def test_filter_that_only_makes_the_fee_lighter_is_not_approved():
    # ADX alto: mesmo acerto, taxa menor.
    trades = [_trade(i, 1.5 if i // 2 % 2 else -1, 40 if i % 2 else 10, 0.2 if i % 2 else 2.0) for i in range(400)]
    rows = {row["key"]: row for row in analysis.rate_filters(trades, 200, [])}
    assert rows["adx_30"]["train_net_change"] > 0 and rows["adx_30"]["test_net_change"] > 0
    assert rows["adx_30"]["verdict"] == "cost_only"


def test_rejected_setup_does_not_take_the_slot():
    first, second = _trade(0, -1, adx=10), _trade(300, 1.5, adx=40)
    first["exit_time"], second["exit_time"] = 900, 1200
    assert service.pick_trades([first, second], []) == [first]
    assert service.pick_trades([first, second], ["adx_30"]) == [second]


def test_summary_counts_streak_and_breakeven():
    summary = analysis.summarize([_trade(i, r, 20) for i, r in enumerate((2, -1, -1, -1, 2))])
    assert summary["worst_losing_streak"] == 3
    assert summary["max_drawdown_r"] == 3
    assert summary["breakeven_rate"] == pytest.approx(33.3)
    assert analysis.summarize([])["average_net_r"] is None
    assert summary["maybe_luck"]
    steady = [_trade(i, 1.5 if i % 2 else -1, 20) for i in range(400)]
    assert not analysis.summarize(steady)["maybe_luck"]


@pytest.fixture()
def database(monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(service, "SessionLocal", factory)
    monkeypatch.setattr(sync, "SessionLocal", factory)
    service.clear_cache()
    yield factory
    service.clear_cache()


class _FakeBinance:
    def __init__(self, pages):
        self.pages, self.starts = pages, []

    def iter_kline_pages(self, symbol, interval, start_ms, end_ms):
        self.starts.append(start_ms)
        return iter(self.pages)


def test_sync_skips_forming_candle_and_resumes(database, monkeypatch):
    now = 1_800_000_000
    monkeypatch.setattr(sync.time, "time", lambda: now)
    page = [[(now - offset) * 1000, "1", "2", "0.5", "1.5", "9"] for offset in (900, 600, 100)]
    provider = _FakeBinance([page])
    assert sync.sync_series(provider, "BTC/USDT", "5m") == 2
    assert sync.last_open_time("BTC/USDT", "5m") == now - 600
    monkeypatch.setattr(sync.time, "time", lambda: now + 400)
    sync.sync_series(provider, "BTC/USDT", "5m")
    assert provider.starts[1] == (now - 300) * 1000


def test_api_report_trades_and_chart(database):
    with database() as db:
        db.add_all(LabCandleModel(symbol="BTC/USDT", timeframe="5m", open_time=r[0], open=r[1], high=r[2],
                                  low=r[3], close=r[4], volume=r[5]) for r in _random_rows(3000))
        db.commit()
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    query = {"symbol": "BTCUSDT", "timeframe": "5m", "strategy": "pullback"}

    report = client.get("/lab/report", params=query).json()
    assert report["train"]["setups"] + report["test"]["setups"] == report["total"]["setups"] > 20
    assert report["curve"][-1]["total_r"] == pytest.approx(report["total"]["total_net_r"], abs=0.1)
    filtered = client.get("/lab/report", params={**query, "filters": "adx_20"}).json()
    assert 0 < filtered["total"]["setups"] < report["total"]["setups"]
    assert filtered["base"] == report["base"]

    trades = client.get("/lab/trades", params={**query, "status": "loss", "limit": 5}).json()
    assert trades["total"] == report["total"]["losses"]
    chart = client.get(f"/lab/trades/{trades['items'][0]['id']}", params=query).json()
    times = [candle["time"] for candle in chart["candles"]]
    assert chart["trade"]["trigger_time"] in times and chart["trade"]["exit_time"] in times
    assert chart["exit_features"]["rsi"] is not None
    evolution = chart["evolution"]
    trade = chart["trade"]
    assert [evolution[0]["time"], evolution[-1]["time"]] == [trade["trigger_time"], trade["exit_time"]]
    assert all(b["time"] - a["time"] == 300 for a, b in zip(evolution, evolution[1:]))
    assert evolution[0]["features"]["adx"] == trade["features"]["adx"]
    assert evolution[-1]["features"] == chart["exit_features"]
    close = next(item["close"] for item in chart["candles"] if item["time"] == trade["trigger_time"])
    side = 1 if trade["side"] == "buy" else -1
    expected = side * (close - trade["entry"]) / abs(trade["entry"] - trade["stop"])
    assert evolution[0]["close_r"] == pytest.approx(expected, abs=0.01)

    # Só há velas de 5m: os outros tempos ficam de fora, sem erro.
    rows = client.get("/lab/compare", params={"symbol": "BTCUSDT"}).json()
    assert {row["timeframe"] for row in rows} == {"5m"} and len(rows) == len(STRATEGIES)
    pullback = next(row for row in rows if row["strategy"] == "pullback")
    assert pullback["average_net_r"] == report["total"]["average_net_r"]
    assert client.get("/lab/compare", params={"symbol": "BTCUSDT"}).json() == rows
    assert client.get("/lab/compare", params={"symbol": "SOLUSDT"}).status_code == 422

    assert client.get("/lab/live", params={**query, "symbol": "SOL/USDT"}).json()["available"] is False
    assert client.get("/lab/report", params={**query, "filters": "nada"}).status_code == 422
    assert client.get("/lab/report", params={**query, "symbol": "ETH/USDT"}).status_code == 422


@pytest.mark.parametrize("key", ["ema_cross", "ff_fd", "rsi_reversal"])
def test_stage_strategies_count_a_tie_as_stop(key):
    from datetime import datetime, timedelta
    from types import SimpleNamespace

    from app.models.domain.enums import CaseOutcome
    from app.registry.strategy_registry import build_strategy_registry

    start = datetime(2026, 1, 1)
    candle = Candle(symbol="X", timeframe="5m", open_time=start, close_time=start + timedelta(minutes=5),
                    open=100, high=120, low=80, close=100, volume=1, source="t")
    case = SimpleNamespace(metadata={"trade_bias": "long", "side": "buy"}, target_price=110,
                           invalidation_price=90, timeout_at=None)
    decision = build_strategy_registry().get(key).should_close_case(case, candle, None)
    assert decision.outcome == CaseOutcome.FAIL
