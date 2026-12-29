"""Aprendizado: registra, vela a vela, o que aconteceu em cada operação de pullback do teste 70%.

Não envia ordem. Só lê velas já fechadas.

- Vela 0 = vela de gatilho. Os indicadores dela são o que se sabia na entrada.
- Cada vela seguinte até o desfecho (alvo, stop ou tempo) grava preço, volume, indicadores,
  R em aberto e o máximo favorável (MFE) e adverso (MAE) até ali.
- Indicadores usam só velas até a vela da linha, sem olhar o futuro.
- Desfecho e R líquido vêm de paper_strategy_trades, não são recalculados aqui.
"""

from __future__ import annotations

import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from app.lab import paper70, strategy_score as ss
from app.storage.database import SessionLocal
from app.storage.models import PaperLearningBarModel, PaperStrategyTradeModel

STRATEGY = "pullback"
KEY = ("symbol", "timeframe", "strategy", "trigger_time", "bar_time")


def _features(window: list[dict[str, Any]]) -> dict[str, Any]:
    """Indicadores da última vela da janela. Só usa velas até ela."""
    closes = ss._values(window, "close")
    highs = ss._values(window, "high")
    lows = ss._values(window, "low")
    volumes = ss._values(window, "volume")

    ema9 = ss._ema_series(closes, 9)[-1]
    ema21 = ss._ema_series(closes, 21)[-1]
    ema200 = ss._ema_series(closes, 200)[-1]
    _, _, hist = ss._macd(closes)
    avg20 = ss._sma(volumes, 20)
    vol_ratio = volumes[-1] / avg20 if avg20 else None

    return {
        "rsi14": ss._rsi(closes, 14),
        "adx14": ss._adx(highs, lows, closes, 14),
        "macd_hist": hist,
        "vol_ratio": vol_ratio,
        "ema9_above_ema21": None if ema9 is None or ema21 is None else int(ema9 > ema21),
        "close_above_ema200": None if ema200 is None or not closes else int(closes[-1] > ema200),
    }


def _bars_for_trade(
    trade: dict[str, Any],
    rows: list[Any],
    dicts: list[dict[str, Any]],
    index_of: dict[int, int],
    seconds: int,
) -> list[dict[str, Any]]:
    """Vela a vela de uma operação, da vela de gatilho até o desfecho."""
    start = index_of[trade["trigger_time"]]
    if trade["exit_time"] is None:
        end = len(rows) - 1
    else:
        end = index_of.get(trade["exit_time"] - seconds, len(rows) - 1)

    entry, stop = trade["entry"], trade["stop"]
    risk = abs(entry - stop)
    buy = trade["side"] == "buy"
    sign = 1 if buy else -1
    mfe = 0.0
    mae = 0.0
    out: list[dict[str, Any]] = []

    for j in range(start, end + 1):
        row = rows[j]
        if buy:
            favorable = (row.high - entry) / risk
            adverse = (row.low - entry) / risk
        else:
            favorable = (entry - row.low) / risk
            adverse = (entry - row.high) / risk
        mfe = max(mfe, favorable)
        mae = min(mae, adverse)
        window = dicts[max(0, j - paper70.WINDOW + 1): j + 1]
        out.append({
            "symbol": trade["symbol"],
            "timeframe": trade["timeframe"],
            "strategy": trade["strategy"],
            "trigger_time": trade["trigger_time"],
            "bar_index": j - start,
            "bar_time": row.open_time,
            "close": row.close,
            "high": row.high,
            "low": row.low,
            "volume": row.volume,
            "r_close": sign * (row.close - entry) / risk,
            "mfe_r": mfe,
            "mae_r": mae,
            **_features(window),
        })
    return out


def refresh() -> int:
    """Regrava as velas de cada operação de pullback. Devolve quantas velas foram gravadas."""
    now = int(time.time())
    written = 0
    with SessionLocal() as db:
        for symbol, timeframe in paper70.PAIRS:
            seconds = paper70.TF_SECONDS[timeframe]
            rows = paper70._closed_rows(symbol, timeframe, now)
            dicts = [paper70._as_dict(r) for r in rows]
            index_of = {r.open_time: i for i, r in enumerate(rows)}
            trades = [
                t for t in paper70._trades_for_pair(symbol, timeframe, rows)
                if t["strategy"] == STRATEGY
            ]
            for trade in trades:
                for bar in _bars_for_trade(trade, rows, dicts, index_of, seconds):
                    values = {**bar, "updated_at": now}
                    statement = insert(PaperLearningBarModel).values(**values)
                    update = {k: statement.excluded[k] for k in values if k not in KEY}
                    db.execute(statement.on_conflict_do_update(index_elements=list(KEY), set_=update))
                    written += 1
        db.commit()
    return written


def _mean(values: list[float | int | None]) -> float | None:
    present = [float(v) for v in values if v is not None]
    return round(sum(present) / len(present), 3) if present else None


def report() -> dict[str, Any]:
    """Pullback: desfechos e indicadores na entrada, por desfecho. Só para estudo."""
    with SessionLocal() as db:
        trades = db.execute(
            select(PaperStrategyTradeModel).where(
                PaperStrategyTradeModel.strategy == STRATEGY,
                PaperStrategyTradeModel.trigger_time >= paper70.STARTED_AT,
            )
        ).scalars().all()
        bars = db.execute(
            select(PaperLearningBarModel).where(PaperLearningBarModel.strategy == STRATEGY)
        ).scalars().all()

    bars_by_trade: dict[tuple[str, str, int], list[PaperLearningBarModel]] = {}
    for b in bars:
        bars_by_trade.setdefault((b.symbol, b.timeframe, b.trigger_time), []).append(b)

    groups: dict[str, list[PaperStrategyTradeModel]] = {}
    for t in trades:
        groups.setdefault(t.status, []).append(t)

    summary: dict[str, Any] = {}
    for status, items in sorted(groups.items()):
        entry_bars = [
            next((b for b in bars_by_trade.get((t.symbol, t.timeframe, t.trigger_time), []) if b.bar_index == 0), None)
            for t in items
        ]
        entry_bars = [b for b in entry_bars if b is not None]
        summary[status] = {
            "count": len(items),
            "mean_net_r": _mean([t.net_r for t in items]),
            "rsi14": _mean([b.rsi14 for b in entry_bars]),
            "adx14": _mean([b.adx14 for b in entry_bars]),
            "vol_ratio": _mean([b.vol_ratio for b in entry_bars]),
            "ema9_above_ema21": _mean([b.ema9_above_ema21 for b in entry_bars]),
            "close_above_ema200": _mean([b.close_above_ema200 for b in entry_bars]),
        }

    losses_reached_1r = 0
    for t in groups.get("loss", []):
        path = bars_by_trade.get((t.symbol, t.timeframe, t.trigger_time), [])
        if path and max(b.mfe_r for b in path) >= 1.0:
            losses_reached_1r += 1

    return {
        "strategy": STRATEGY,
        "started_at": paper70.STARTED_AT,
        "trades": len(trades),
        "by_status": summary,
        "losses_that_reached_1r": losses_reached_1r,
    }


def bars_for_pair(symbol: str, timeframe: str) -> list[dict[str, Any]]:
    """Pullback de um par e tempo: cada operação com as velas dela, da vela de gatilho ao desfecho."""
    with SessionLocal() as db:
        rows = db.execute(
            select(PaperLearningBarModel).where(
                PaperLearningBarModel.symbol == symbol,
                PaperLearningBarModel.timeframe == timeframe,
                PaperLearningBarModel.strategy == STRATEGY,
            ).order_by(PaperLearningBarModel.trigger_time, PaperLearningBarModel.bar_index)
        ).scalars().all()

    grouped: dict[int, list[dict[str, Any]]] = {}
    for b in rows:
        grouped.setdefault(b.trigger_time, []).append({
            "bar_index": b.bar_index,
            "bar_time": b.bar_time,
            "close": b.close,
            "r_close": b.r_close,
            "mfe_r": b.mfe_r,
            "mae_r": b.mae_r,
            "rsi14": b.rsi14,
            "adx14": b.adx14,
            "macd_hist": b.macd_hist,
            "vol_ratio": b.vol_ratio,
            "ema9_above_ema21": b.ema9_above_ema21,
            "close_above_ema200": b.close_above_ema200,
        })
    return [{"trigger_time": t, "bars": bars} for t, bars in sorted(grouped.items())]
