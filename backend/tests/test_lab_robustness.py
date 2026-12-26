import random

import pytest

from app.lab import analysis, robustness, service
from app.lab.indicators import Candles, Market
from app.lab.setups import Params, STRATEGIES, WARMUP
from tests.test_lab import _random_rows

STEP = 3600
AXES = [("reward_risk", (1.0, 1.5, 2.0)), ("timeout_bars", (10, 20, 30))]
CELLS = [(a, b) for a in AXES[0][1] for b in AXES[1][1]]


def _row(time: int, net_r: float, exit_time: int | None = None) -> dict:
    return {"trigger_time": time, "exit_time": time if exit_time is None else exit_time,
            "status": "gain" if net_r > 0 else "loss", "net_r": net_r}


def _rows(net_r: float, count: int = 40) -> list[dict]:
    return [_row(i * STEP, net_r) for i in range(count)]


def test_sensitivity_tells_a_plateau_from_a_lucky_point():
    good = {cell: _rows(0.2) for cell in CELLS}
    assert robustness.sensitivity(good, AXES, Params())["verdict"] == "passed"
    alone = {cell: _rows(0.2 if cell == (1.5, 20) else -0.1) for cell in CELLS}
    result = robustness.sensitivity(alone, AXES, Params())
    assert (result["verdict"], result["neighbors"], result["good_neighbors"]) == ("isolated", 8, 0)
    assert robustness.sensitivity({c: _rows(-0.1) for c in CELLS}, AXES, Params())["verdict"] == "losing"
    assert robustness.sensitivity({c: _rows(0.2, 29) for c in CELLS}, AXES, Params())["verdict"] == "few_data"


def test_grid_always_holds_the_chosen_values():
    axes = robustness.grid_axes("pullback", Params(stop_atr=0.6, reward_risk=9))
    assert dict(axes)["stop_atr"][2] == 0.6 and dict(axes)["reward_risk"][-1] == 9
    assert [name for name, _ in robustness.grid_axes("rsi_reversal", Params())] == ["timeout_bars"]


def _walk(cells: dict) -> dict:
    times = [i * STEP for i in range(WARMUP + 12 * 100)]
    return robustness.walk_forward(cells, [("reward_risk", tuple(c[0] for c in cells))], times)


def test_walk_forward_chooses_with_the_past_only():
    change = (WARMUP + 600) * STEP
    times = [(WARMUP + i) * STEP for i in range(0, 1200, 5)]
    # A é boa até a primeira escolha e ruim depois; B é o contrário.
    a = [_row(t, 0.5 if t < change else -0.5) for t in times]
    b = [_row(t, -0.5 if t < change else 0.5) for t in times]
    result = _walk({(1.0,): a, (2.0,): b})
    first = result["folds"][0]
    assert (first["chosen"], first["train_net_r"], first["test_net_r"]) == ([1.0], 0.5, -0.5)
    assert result["folds"][-1]["chosen"] == [2.0] and len(result["folds"]) == 6


def test_walk_forward_ignores_a_trade_still_open_on_the_day_of_the_choice():
    start = (WARMUP + 600) * STEP
    rows = [_row((WARMUP + i) * STEP, 0.1) for i in range(0, 595, 10)]
    rows.append(_row(start - STEP, 50, exit_time=start + 5 * STEP))
    fold = _walk({(1.0,): rows})["folds"][0]
    assert fold["train_net_r"] == pytest.approx(0.1)


def test_walk_forward_verdicts():
    times = [(WARMUP + i) * STEP for i in range(0, 1200, 5)]
    split = (WARMUP + 600) * STEP
    assert _walk({(1.0,): [_row(t, 0.2) for t in times]})["verdict"] == "passed"
    assert _walk({(1.0,): [_row(t, -0.2) for t in times]})["verdict"] == "losing"
    assert _walk({(1.0,): [_row(t, 1.0 if t < split else 0.01) for t in times]})["verdict"] == "decayed"
    assert _walk({(1.0,): [_row(t, 0.2) for t in times[:20]]})["verdict"] == "few_data"


def test_block_summary_gives_the_same_drawdown_as_the_full_path(monkeypatch):
    rng = random.Random(1)
    net = [rng.choice((1.4, -1.1)) for _ in range(60)]
    order = [3, 59, 20, 41, 7, 33]
    monkeypatch.setattr(robustness.random.Random, "choices", lambda self, blocks, k: [blocks[i] for i in order[:k]])
    result = robustness.bootstrap(net, paths=1)
    path = [value for start in order for value in (net + net[:9])[start : start + 10]]
    summary = analysis.summarize([
        {"trigger_time": 0, "status": "gain", "net_r": v, "gross_r": v, "fee_r": 0, "ambiguous": False} for v in path])
    assert result["drawdown_95_r"] == pytest.approx(summary["max_drawdown_r"], abs=0.051)
    assert result["final_50_r"] == pytest.approx(sum(path), abs=0.051)


def test_bootstrap_verdicts_and_repeatability():
    assert robustness.bootstrap([1.0] * 29)["verdict"] == "few_data"
    assert robustness.bootstrap([-1.0, 0.5] * 50, 200)["verdict"] == "losing"
    assert robustness.bootstrap([1.5, -1.0] * 100, 200)["verdict"] == "passed"
    fragile = [5.0] * 5 + [-0.2] * 95
    assert robustness.bootstrap(fragile, 500)["verdict"] == "fragile"
    assert robustness.bootstrap(fragile, 200) == robustness.bootstrap(fragile, 200)


@pytest.mark.parametrize("strategy", STRATEGIES)
def test_chosen_point_matches_the_report(strategy, monkeypatch):
    market = Market(Candles.from_rows(_random_rows(3000)))
    monkeypatch.setattr(service, "_market", lambda *_: market)
    service.clear_cache()
    for filters in ([], ["adx_20"]):
        report = service.report("BTC/USDT", "5m", strategy, Params(), filters)["total"]
        result = service.robustness_report("BTC/USDT", "5m", strategy, Params(), filters)
        chosen = result["sensitivity"]["chosen"]
        cell = next(c for c in result["sensitivity"]["cells"] if c["values"] == chosen)
        assert (cell["closed"], cell["average_net_r"]) == (report["closed"], report["average_net_r"])
        assert result["bootstrap"]["closed"] == report["closed"]
    service.clear_cache()
