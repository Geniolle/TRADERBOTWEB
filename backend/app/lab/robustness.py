"""Três testes que separam uma regra boa de um backtest com sorte.

1. Sensibilidade: o resultado continua bom em volta dos valores escolhidos?
2. Walk-forward: os melhores valores do passado continuam bons no mês seguinte?
3. Bootstrap em blocos: qual queda esperar se as mesmas operações viessem noutra ordem?
"""

from __future__ import annotations

import random
from bisect import bisect_left
from dataclasses import replace
from itertools import product
from math import ceil

from app.lab import analysis
from app.lab.engine import CLOSED, features_at, panel_score, simulate
from app.lab.indicators import Market
from app.lab.setups import Params, STRATEGIES, WARMUP

GRID: dict[str, tuple[float, ...]] = {
    "reward_risk": (1.0, 1.5, 2.0, 2.5, 3.0, 4.0),
    "stop_atr": (0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5),
    "timeout_bars": (5, 10, 15, 20, 30, 40, 60),
    "entry_bars": (1, 2, 3, 5, 8, 12),
}
GOOD_NEIGHBORS = 0.7
TRAIN_MONTHS, TOTAL_MONTHS = 6, 12
MIN_EFFICIENCY = 0.5
PATHS, BLOCK = 5000, 10
MIN_PROFIT_CHANCE = 0.95

Cell = tuple[float, ...]


def grid_axes(strategy: str, params: Params) -> list[tuple[str, tuple[float, ...]]]:
    """Até dois ajustes que a estratégia usa, sempre com o valor escolhido na grade.

    Nas estratégias de alvo fixo, o alvo faz parte da regra e por isso não varia.
    """
    # Ordens a mercado executam na vela seguinte: entry_bars não muda nada nelas.
    unused = {"entry_bars"} if strategy in ("ema_cross", "ff_fd", "rsi_reversal") else set()
    names = [name for name in GRID if name in STRATEGIES[strategy].params and name not in unused][:2]
    axes = []
    for name in names:
        chosen, values = getattr(params, name), list(GRID[name])
        closest = min(range(len(values)), key=lambda i: abs(values[i] - chosen))
        values[closest] = chosen
        axes.append((name, tuple(values)))
    return axes


def simulate_grid(
    m: Market, strategy: str, params: Params, filters: list[str], axes: list[tuple[str, tuple[float, ...]]]
) -> dict[Cell, list[dict]]:
    """Setups aceitos pelos filtros, já simulados, em cada ponto da grade."""
    tests = [analysis.FILTERS[key].test for key in filters]
    accepted: dict[tuple[int, int], bool] = {}

    def accept(index: int, side: int) -> bool:
        if not tests:
            return True
        # Os indicadores não dependem dos ajustes: calcula uma vez por gatilho.
        if (index, side) not in accepted:
            features = features_at(m, index, side)
            features["side"], features["panel_score"] = side, panel_score(features)
            accepted[index, side] = all(test(features) for test in tests)
        return accepted[index, side]

    times, names = m.candles.time, [name for name, _ in axes]
    cells: dict[Cell, list[dict]] = {}
    for cell in product(*(values for _, values in axes)):
        point = replace(params, **dict(zip(names, cell)))
        rows = cells[cell] = []
        for setup in STRATEGIES[strategy].find(m, point):
            if not accept(setup.index, setup.side):
                continue
            trade = simulate(m, setup, point)
            rows.append({
                "trigger_time": times[setup.index],
                "exit_time": None if trade.exit_index is None else times[trade.exit_index],
                "status": trade.status,
                "net_r": trade.net_r,
            })
    return cells


def _net(trades: list[dict]) -> list[float]:
    return [trade["net_r"] for trade in trades if trade["status"] in CLOSED]


def _average(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _rounded(value: float | None, digits: int = 3) -> float | None:
    return None if value is None else round(value, digits)


def sensitivity(
    cells: dict[Cell, list[dict]], axes: list[tuple[str, tuple[float, ...]]], params: Params
) -> dict:
    chosen = tuple(getattr(params, name) for name, _ in axes)
    results = {cell: _net(analysis.one_at_a_time(rows)) for cell, rows in cells.items()}

    def good(cell: Cell) -> bool:
        values = results[cell]
        return len(values) >= analysis.MIN_TRADES and sum(values) > 0

    def position(cell: Cell) -> list[int]:
        return [values.index(value) for (_, values), value in zip(axes, cell)]

    center = position(chosen)
    neighbors = [
        cell for cell in results
        if cell != chosen and all(abs(a - b) <= 1 for a, b in zip(position(cell), center))
    ]
    good_neighbors = sum(map(good, neighbors))
    if len(results[chosen]) < analysis.MIN_TRADES:
        verdict = "few_data"
    elif not good(chosen):
        verdict = "losing"
    else:
        verdict = "passed" if good_neighbors >= GOOD_NEIGHBORS * len(neighbors) else "isolated"
    return {
        "verdict": verdict,
        "axes": [{"param": name, "values": list(values)} for name, values in axes],
        "chosen": list(chosen),
        "neighbors": len(neighbors),
        "good_neighbors": good_neighbors,
        "good_cells": sum(map(good, results)),
        "cells": [
            {"values": list(cell), "closed": len(values), "average_net_r": _rounded(_average(values))}
            for cell, values in results.items()
        ],
    }


def walk_forward(
    cells: dict[Cell, list[dict]], axes: list[tuple[str, tuple[float, ...]]], times: list[int]
) -> dict:
    """Escolhe os valores em 6 partes de 12 do histórico e opera a parte seguinte, uma de cada vez."""
    first, end = times[WARMUP], times[-1] + times[1] - times[0]
    # Limites alinhados às velas: nenhuma vela da busca termina dentro do teste.
    marks = [
        times[bisect_left(times, first + (end - first) * month / TOTAL_MONTHS)] for month in range(TOTAL_MONTHS)
    ] + [end]
    folds, results, free_from = [], [], 0
    for month in range(TRAIN_MONTHS, TOTAL_MONTHS):
        train_start, test_start, test_end = marks[month - TRAIN_MONTHS], marks[month], marks[month + 1]
        best: tuple[float, Cell] | None = None
        for cell, rows in cells.items():
            window = [row for row in rows if train_start <= row["trigger_time"] < test_start]
            # Só conta o que já tinha terminado no dia da escolha.
            known = _net([
                row for row in analysis.one_at_a_time(window)
                if row["exit_time"] is not None and row["exit_time"] < test_start
            ])
            if len(known) >= analysis.MIN_TRADES:
                average = sum(known) / len(known)
                if best is None or average > best[0]:
                    best = average, cell
        fold = {"test_start": test_start, "test_end": test_end, "chosen": None, "train_net_r": None,
                "closed": 0, "test_net_r": None, "total_net_r": 0.0}
        if best is not None:
            window = [row for row in cells[best[1]] if max(test_start, free_from) <= row["trigger_time"] < test_end]
            trades = analysis.one_at_a_time(window)
            net = _net(trades)
            if trades:  # a operação que passa do fim do mês ocupa a vaga do mês seguinte
                last_exit = trades[-1]["exit_time"]
                free_from = end if last_exit is None else last_exit
            results += net
            fold.update(chosen=list(best[1]), train_net_r=best[0], closed=len(net),
                        test_net_r=_average(net), total_net_r=sum(net))
        folds.append(fold)

    train = _average([fold["train_net_r"] for fold in folds if fold["chosen"] is not None])
    test = _average(results)
    if len(results) < analysis.MIN_TRADES or train is None or test is None:
        verdict = "few_data"
    elif test <= 0:
        verdict = "losing"
    else:
        verdict = "passed" if test >= MIN_EFFICIENCY * train else "decayed"
    return {
        "verdict": verdict,
        "params": [name for name, _ in axes],
        "closed": len(results),
        "train_net_r": _rounded(train),
        "test_net_r": _rounded(test),
        "total_net_r": round(sum(results), 1),
        "efficiency": round(100 * test / train, 1) if train and train > 0 and test is not None else None,
        "folds": [
            {**fold, "train_net_r": _rounded(fold["train_net_r"]), "test_net_r": _rounded(fold["test_net_r"]),
             "total_net_r": round(fold["total_net_r"], 1)}
            for fold in folds
        ],
    }


def _block(values: list[float]) -> tuple[float, float, float, float]:
    """Total, ponto mais alto, ponto mais baixo e maior queda dentro do bloco."""
    total = high = low = drop = 0.0
    for value in values:
        total += value
        high, low = max(high, total), min(low, total)
        drop = max(drop, high - total)
    return total, high, low, drop


def bootstrap(net: list[float], paths: int = PATHS) -> dict:
    """Sorteia blocos de operações seguidas, para manter as sequências ruins juntas."""
    summary = {"closed": len(net), "paths": paths, "block": BLOCK}
    if len(net) < analysis.MIN_TRADES:
        return {**summary, "verdict": "few_data", "average_net_r": _rounded(_average(net)), "history_drawdown_r": None,
                "median_drawdown_r": None, "drawdown_95_r": None, "profit_chance": None,
                "final_5_r": None, "final_50_r": None, "final_95_r": None}
    # O fim da lista continua no começo: assim toda operação tem a mesma chance de sair.
    circle = net + net[: BLOCK - 1]
    blocks = [_block(circle[start : start + BLOCK]) for start in range(len(net))]
    count = max(1, round(len(net) / BLOCK))
    rng = random.Random(2026)  # semente fixa: a mesma pergunta dá sempre a mesma resposta
    finals, drawdowns = [], []
    for _ in range(paths):
        total = peak = drawdown = 0.0
        for change, high, low, drop in rng.choices(blocks, k=count):
            drawdown = max(drawdown, drop, peak - total - low)
            peak = max(peak, total + high)
            total += change
        finals.append(total)
        drawdowns.append(drawdown)
    finals.sort()
    drawdowns.sort()

    def percentile(values: list[float], share: float) -> float:
        return round(values[ceil(share * len(values)) - 1], 1)

    chance = sum(value > 0 for value in finals) / paths
    if sum(net) <= 0:
        verdict = "losing"
    else:
        verdict = "passed" if chance >= MIN_PROFIT_CHANCE else "fragile"
    return {
        **summary,
        "verdict": verdict,
        "average_net_r": _rounded(_average(net)),
        "history_drawdown_r": round(_block(net)[3], 1),
        "median_drawdown_r": percentile(drawdowns, 0.5),
        "drawdown_95_r": percentile(drawdowns, 0.95),
        "profit_chance": round(100 * chance, 1),
        "final_5_r": percentile(finals, 0.05),
        "final_50_r": percentile(finals, 0.5),
        "final_95_r": percentile(finals, 0.95),
    }


def run_all(m: Market, strategy: str, params: Params, filters: list[str]) -> dict:
    axes = grid_axes(strategy, params)
    cells = simulate_grid(m, strategy, params, filters, axes)
    chosen = tuple(getattr(params, name) for name, _ in axes)
    result = {
        "sensitivity": sensitivity(cells, axes, params),
        "walk_forward": walk_forward(cells, axes, m.candles.time),
        "bootstrap": bootstrap(_net(analysis.one_at_a_time(cells[chosen]))),
    }
    return {"passed": all(test["verdict"] == "passed" for test in result.values()), **result}
