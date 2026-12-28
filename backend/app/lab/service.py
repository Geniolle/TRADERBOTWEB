"""Liga banco, motor e análise. Guarda em memória o que é caro de recalcular."""

from __future__ import annotations

import threading
from collections import OrderedDict
from dataclasses import asdict

from sqlalchemy import func, select

from app.lab import analysis, robustness
from app.lab.engine import Trade, features_at, panel_score, simulate_all
from app.lab.indicators import Candles, Market
from app.lab.setups import Params, STRATEGIES, WARMUP
from app.lab.sync import SYMBOLS, TIMEFRAMES, last_open_time
from app.storage.database import SessionLocal
from app.storage.models import LabCandleModel

MIN_CANDLES = WARMUP + 100
CHART_MARGIN = 60


class LabError(ValueError):
    """Pedido inválido ou histórico ainda indisponível."""


_lock = threading.Lock()
_markets: dict[tuple[str, str], Market] = {}
_trades: OrderedDict[tuple, list[dict]] = OrderedDict()
_MAX_CACHED_SETUPS = 200_000  # cerca de 500 MB


# Separado: os testes de robustez demoram e não podem travar o gráfico ao vivo.
_robustness_lock = threading.Lock()
_robustness: OrderedDict[tuple, dict] = OrderedDict()
_MAX_ROBUSTNESS = 50


# Resumo por estratégia e tempo. Vale por um dia: meses de dados não mudam com uma vela.
_compare: dict[tuple[str, str, str], tuple[int, dict]] = {}


def clear_cache() -> None:
    _compare.clear()
    with _robustness_lock:
        _robustness.clear()
    with _lock:
        _markets.clear()
        _trades.clear()


def normalize_symbol(symbol: str) -> str:
    wanted = symbol.replace("/", "").upper()
    return next((item for item in SYMBOLS if item.replace("/", "") == wanted), symbol)


def _load(symbol: str, timeframe: str) -> Candles:
    model = LabCandleModel
    with SessionLocal() as db:
        rows = db.execute(
            select(
                model.open_time, model.open, model.high, model.low, model.close, model.volume,
                model.taker_buy_volume,
            )
            .where(model.symbol == symbol, model.timeframe == timeframe)
            .order_by(model.open_time)
        ).all()
    return Candles.from_rows(rows)


def _market(symbol: str, timeframe: str) -> Market:
    if symbol not in SYMBOLS or timeframe not in TIMEFRAMES:
        raise LabError("O laboratório só tem histórico de BTC/USDT e ETH/USDT, de 1m a 1d.")
    latest = last_open_time(symbol, timeframe)
    cached = _markets.get((symbol, timeframe))
    if cached is not None and latest is not None and cached.candles.time[-1] == latest:
        return cached
    candles = _load(symbol, timeframe)
    if len(candles) < MIN_CANDLES:
        raise LabError("O histórico ainda está sendo baixado. Tente de novo em instantes.")
    # As simulações antigas desta série não servem mais: a chave inclui a última vela.
    for key in [key for key in _trades if key[:2] == (symbol, timeframe)]:
        del _trades[key]
    _markets[(symbol, timeframe)] = market = Market(candles)
    return market


def _serialize(m: Market, trade: Trade) -> dict:
    setup, step = trade.setup, m.candles.time[1] - m.candles.time[0]
    times = m.candles.time

    def at(index: int | None) -> int | None:
        return None if index is None else times[index]

    features = features_at(m, setup.index, setup.side)
    features["side"] = setup.side
    features["panel_score"] = panel_score(features)
    impulse = setup.impulse
    return {
        "id": times[setup.index],
        "side": "buy" if setup.side == 1 else "sell",
        "status": trade.status,
        "trigger_time": times[setup.index],
        "armed_at": times[setup.index] + step,  # fechamento da vela de gatilho
        "entry": setup.entry,
        "stop": setup.stop,
        "target": setup.target,
        "fill_time": at(trade.fill_index),
        "fill_price": trade.fill_price,
        "exit_time": at(trade.exit_index),
        "exit_price": trade.exit_price,
        "bars": None if trade.fill_index is None or trade.exit_index is None
        else trade.exit_index - trade.fill_index + 1,
        "gross_r": trade.gross_r,
        "fee_r": trade.fee_r,
        "net_r": trade.net_r,
        "mfe_r": trade.mfe_r,
        "mae_r": trade.mae_r,
        "ambiguous": trade.ambiguous,
        "zone": setup.zone,
        "impulse": None if impulse is None else {
            "start_time": times[impulse[0]], "start_price": impulse[1],
            "end_time": times[impulse[2]], "end_price": impulse[3],
        },
        "features": features,
    }


def _setups(symbol: str, timeframe: str, strategy: str, params: Params) -> tuple[Market, list[dict]]:
    """Todos os setups da série, cada um já simulado."""
    if strategy not in STRATEGIES:
        raise LabError(f"Estratégia desconhecida: {strategy}")
    # Uma conta por vez: evita refazer a mesma simulação em pedidos simultâneos.
    with _lock:
        market = _market(symbol, timeframe)
        key = (symbol, timeframe, strategy, params, market.candles.time[-1])
        trades = _trades.get(key)
        if trades is None:
            trades = [_serialize(market, trade) for trade in simulate_all(market, strategy, params)]
            _trades[key] = trades
            while len(_trades) > 1 and sum(map(len, _trades.values())) > _MAX_CACHED_SETUPS:
                _trades.popitem(last=False)
        else:
            _trades.move_to_end(key)
        return market, trades


def _check_filters(filters: list[str]) -> None:
    unknown = [key for key in filters if key not in analysis.FILTERS]
    if unknown:
        raise LabError(f"Indicador desconhecido: {', '.join(unknown)}")


def pick_trades(setups: list[dict], filters: list[str]) -> list[dict]:
    """Aplica os filtros e depois opera um setup por vez.

    Um setup recusado pelo filtro não ocupa a vaga, então o seguinte pode entrar. Por isso
    o filtro age aqui, sobre todos os setups, e não sobre as operações já escolhidas.
    """
    _check_filters(filters)
    tests = [analysis.FILTERS[key].test for key in filters]
    return analysis.one_at_a_time([s for s in setups if all(test(s["features"]) for test in tests)])


def _split_time(market: Market) -> int:
    first, last = market.candles.time[WARMUP], market.candles.time[-1]
    return int(first + (last - first) * analysis.TRAIN_SHARE)


def options() -> dict:
    with SessionLocal() as db:
        rows = db.execute(
            select(
                LabCandleModel.symbol, LabCandleModel.timeframe, func.count(),
                func.min(LabCandleModel.open_time), func.max(LabCandleModel.open_time),
            ).group_by(LabCandleModel.symbol, LabCandleModel.timeframe)
        ).all()
    return {
        "symbols": list(SYMBOLS),
        "timeframes": list(TIMEFRAMES),
        "defaults": asdict(Params()),
        "strategies": [
            {"key": item.key, "name": item.name, "rule": item.rule, "params": list(item.params)}
            for item in STRATEGIES.values()
        ],
        "history": [
            {"symbol": r[0], "timeframe": r[1], "candles": r[2], "first": r[3], "last": r[4]} for r in rows
        ],
    }


def report(symbol: str, timeframe: str, strategy: str, params: Params, filters: list[str]) -> dict:
    market, setups = _setups(normalize_symbol(symbol), timeframe, strategy, params)
    kept, split_time = pick_trades(setups, filters), _split_time(market)
    train, test = analysis.split(kept, split_time)
    return {
        "candles": len(market.candles),
        "first_time": market.candles.time[0],
        "last_time": market.candles.time[-1],
        "split_time": split_time,
        "base": analysis.summarize(pick_trades(setups, [])),
        "total": analysis.summarize(kept),
        "train": analysis.summarize(train),
        "test": analysis.summarize(test),
        "indicators": analysis.rate_filters(kept, split_time, filters),
        "breakdown": analysis.breakdown(kept),
        "curve": analysis.equity_curve(kept),
    }


def robustness_report(symbol: str, timeframe: str, strategy: str, params: Params, filters: list[str]) -> dict:
    if strategy not in STRATEGIES:
        raise LabError(f"Estratégia desconhecida: {strategy}")
    _check_filters(filters)
    symbol = normalize_symbol(symbol)
    with _robustness_lock:
        with _lock:
            market = _market(symbol, timeframe)
        key = (symbol, timeframe, strategy, params, tuple(sorted(filters)), market.candles.time[-1])
        if key not in _robustness:
            _robustness[key] = robustness.run_all(market, strategy, params, filters)
            while len(_robustness) > _MAX_ROBUSTNESS:
                _robustness.popitem(last=False)
        return _robustness[key]


def list_trades(
    symbol: str, timeframe: str, strategy: str, params: Params, filters: list[str],
    status: str | None, offset: int, limit: int,
) -> dict:
    _, setups = _setups(normalize_symbol(symbol), timeframe, strategy, params)
    kept = [t for t in pick_trades(setups, filters) if status is None or t["status"] == status]
    kept.reverse()
    return {"total": len(kept), "items": [{**t, "reading": analysis.explain(t)} for t in kept[offset : offset + limit]]}


def trade_chart(symbol: str, timeframe: str, strategy: str, params: Params, trade_id: int) -> dict:
    market, setups = _setups(normalize_symbol(symbol), timeframe, strategy, params)
    trade = next((item for item in setups if item["id"] == trade_id), None)
    if trade is None:
        raise LabError("Operação não encontrada com estes parâmetros.")
    c, times = market.candles, market.candles.time
    step = times[1] - times[0]
    end_time = trade["exit_time"] or times[-1]
    first = max(0, times.index(trade_id) - CHART_MARGIN)
    last = min(len(c), first + CHART_MARGIN + (end_time - trade_id) // step + CHART_MARGIN // 2)
    side = 1 if trade["side"] == "buy" else -1
    risk = abs(trade["entry"] - trade["stop"])
    # Vela a vela, do gatilho até a saída (ou até a última vela, se ainda não saiu).
    evolution = [
        {
            "time": times[i],
            "close_r": round(side * (c.close[i] - trade["entry"]) / risk, 2),
            "features": features_at(market, i, side),
        }
        for i in range(times.index(trade_id), times.index(end_time) + 1)
    ]
    return {
        "trade": {**trade, "reading": analysis.explain(trade)},
        "exit_features": evolution[-1]["features"] if trade["exit_time"] is not None else None,
        "evolution": evolution,
        "candles": [
            {
                "time": times[i], "open": c.open[i], "high": c.high[i], "low": c.low[i], "close": c.close[i],
                "ema9": market.ema9[i], "ema21": market.ema21[i],
                "ema200": market.ema200[i] if i >= WARMUP else None,
            }
            for i in range(first, last)
        ],
    }


def live(symbol: str, timeframe: str, strategy: str) -> dict:
    """Operações recentes para o gráfico ao vivo. Mesmo motor e mesmos níveis do histórico."""
    name = normalize_symbol(symbol)
    if name not in SYMBOLS or timeframe not in TIMEFRAMES:
        return {"available": False, "trades": []}
    _, setups = _setups(name, timeframe, strategy, Params())
    trades = pick_trades(setups, [])
    return {
        "available": True,
        "trades": [{**trade, "reading": analysis.explain(trade)} for trade in trades[-30:]],
    }


def compare(symbol: str) -> list[dict]:
    """Todas as estratégias em todos os tempos, com os parâmetros padrão."""
    rows = []
    name = normalize_symbol(symbol)
    for timeframe in TIMEFRAMES:
        day = (last_open_time(name, timeframe) or 0) // 86400
        for strategy in STRATEGIES.values():
            saved = _compare.get((name, timeframe, strategy.key))
            if saved is not None and saved[0] == day:
                rows.append(saved[1])
                continue
            try:
                market, setups = _setups(name, timeframe, strategy.key, Params())
            except LabError:
                if name not in SYMBOLS:
                    raise
                break  # histórico deste tempo ainda baixando: mostra os outros
            trades = pick_trades(setups, [])
            train, test = analysis.split(trades, _split_time(market))
            total = analysis.summarize(trades)
            row = {
                "strategy": strategy.key, "name": strategy.name, "timeframe": timeframe,
                "closed": total["closed"], "hit_rate": total["hit_rate"],
                "positive_rate": total["positive_rate"], "maybe_luck": total["maybe_luck"],
                "timeouts": total["timeouts"], "ambiguous": total["ambiguous"],
                "average_gross_r": total["average_gross_r"], "average_fee_r": total["average_fee_r"],
                "average_net_r": total["average_net_r"],
                "train_net_r": analysis.summarize(train)["average_net_r"],
                "test_net_r": analysis.summarize(test)["average_net_r"],
            }
            _compare[(name, timeframe, strategy.key)] = (day, row)
            rows.append(row)
    return rows
