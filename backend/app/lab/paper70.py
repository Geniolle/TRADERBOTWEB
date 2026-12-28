"""Teste 70%: as cinco estratégias do painel com score ≥ 70 viram operação simulada. Não envia ordem.

- Gatilho: vela fechada com score ≥ 70 e direção definida (Rompimento de Volatilidade fica de fora: direção sempre neutra).
- Entrada: fechamento da vela de gatilho.
- Stop e alvo: Cruzamento de Médias usa 0,10% e 0,15%, como no Laboratório. As outras usam stop de 1 ATR14
  e alvo de 1,5 × o risco. Regra provisória, aprovada pelo usuário.
- Resolução: stop, alvo ou 48 velas (fecha no fechamento da última). Empate na mesma vela conta como stop.
- Taxa: 0,1% por lado. Uma operação aberta por estratégia, par e tempo.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any, NamedTuple

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from app.lab import paper, strategy_score as ss
from app.storage.database import SessionLocal
from app.storage.models import LabCandleModel, PaperStrategyTradeModel

PAIRS = paper.PAIRS
STARTED_AT = paper.STARTED_AT
TF_SECONDS = {"1h": 3600, "4h": 14400}
THRESHOLD = ss.TRIGGER_MIN_SCORE
WINDOW = 1000
TIMEOUT_BARS = 48
FEE_PER_SIDE = 0.001
RR = 1.5
CROSS_STOP = 0.001
CROSS_TARGET = 0.0015
CLOSED = frozenset({"gain", "loss", "timeout"})
KEY = ("symbol", "timeframe", "strategy", "trigger_time")

# Cache das pontuações por vela fechada: (símbolo, tempo, abertura) -> {estratégia: (direção, score)}.
# Uma vela fechada não muda, então avaliar cada uma uma vez basta.
_scores: dict[tuple[str, str, int], dict[str, tuple[str, int]]] = {}


class Row(NamedTuple):
    open_time: int
    open: float
    high: float
    low: float
    close: float
    volume: float


def _closed_rows(symbol: str, timeframe: str, now: int) -> list[Row]:
    seconds = TF_SECONDS[timeframe]
    with SessionLocal() as db:
        rows = db.execute(
            select(
                LabCandleModel.open_time,
                LabCandleModel.open,
                LabCandleModel.high,
                LabCandleModel.low,
                LabCandleModel.close,
                LabCandleModel.volume,
            )
            .where(LabCandleModel.symbol == symbol, LabCandleModel.timeframe == timeframe)
            .order_by(LabCandleModel.open_time)
        ).all()
    return [Row(*r) for r in rows if r.open_time + seconds <= now]


def _as_dict(row: Row) -> dict[str, Any]:
    # Mesmo formato que a API entrega ao painel: data ISO em UTC e números como texto.
    stamp = datetime.fromtimestamp(row.open_time, timezone.utc).replace(tzinfo=None).isoformat()
    return {
        "open_time": stamp,
        "open": str(row.open),
        "high": str(row.high),
        "low": str(row.low),
        "close": str(row.close),
        "volume": str(row.volume),
    }


def _scores_at(dicts: list[dict[str, Any]], i: int, key: tuple[str, str, int]) -> dict[str, tuple[str, int]]:
    if key not in _scores:
        window = dicts[max(0, i - WINDOW + 1): i + 1]
        _scores[key] = {
            name: (result["direction"], result["score"])
            for name, fn in ss.SCORERS.items()
            for result in [fn(window)]
        }
    return _scores[key]


def _levels(strategy: str, side: str, entry: float, window: list[dict[str, Any]]) -> tuple[float, float] | None:
    if strategy == "crossover":
        if side == "buy":
            return entry * (1 - CROSS_STOP), entry * (1 + CROSS_TARGET)
        return entry * (1 + CROSS_STOP), entry * (1 - CROSS_TARGET)
    atr = ss.atr14(window)
    if atr is None or atr <= 0:
        return None
    if side == "buy":
        return entry - atr, entry + RR * atr
    return entry + atr, entry - RR * atr


def _resolve(side: str, stop: float, target: float, future: list[Row]) -> tuple[str, float | None, int | None]:
    checked = future[:TIMEOUT_BARS]
    for k, candle in enumerate(checked):
        if side == "buy":
            hit_stop, hit_target = candle.low <= stop, candle.high >= target
        else:
            hit_stop, hit_target = candle.high >= stop, candle.low <= target
        if hit_stop:
            return "loss", stop, k
        if hit_target:
            return "gain", target, k
    if len(future) >= TIMEOUT_BARS:
        return "timeout", future[TIMEOUT_BARS - 1].close, TIMEOUT_BARS - 1
    return "open", None, None


def _trades_for_pair(symbol: str, timeframe: str, rows: list[Row]) -> list[dict[str, Any]]:
    seconds = TF_SECONDS[timeframe]
    dicts = [_as_dict(r) for r in rows]
    busy_until: dict[str, float] = {}
    trades: list[dict[str, Any]] = []

    for i, row in enumerate(rows):
        if row.open_time < STARTED_AT:
            continue
        scores = _scores_at(dicts, i, (symbol, timeframe, row.open_time))
        for strategy in ss.SCORERS:
            direction, score = scores[strategy]
            if direction == "neutral" or score < THRESHOLD:
                continue
            if i <= busy_until.get(strategy, -1):
                continue
            side = "buy" if direction == "buy" else "sell"
            entry = row.close
            levels = _levels(strategy, side, entry, dicts[max(0, i - WINDOW + 1): i + 1])
            if levels is None:
                continue
            stop, target = levels
            risk = abs(entry - stop)
            if risk <= 0:
                continue
            status, exit_price, k = _resolve(side, stop, target, rows[i + 1:])
            sign = 1 if side == "buy" else -1
            gross = net = None
            exit_time = None
            if exit_price is not None:
                gross = sign * (exit_price - entry) / risk
                fee = (entry + exit_price) * FEE_PER_SIDE / risk
                net = gross - fee
                exit_time = rows[i + 1 + k].open_time + seconds
                busy_until[strategy] = i + 1 + k
            else:
                busy_until[strategy] = float("inf")
            trades.append({
                "symbol": symbol,
                "timeframe": timeframe,
                "strategy": strategy,
                "trigger_time": row.open_time,
                "side": side,
                "score": score,
                "entry": entry,
                "stop": stop,
                "target": target,
                "status": status,
                "gross_r": gross,
                "net_r": net,
                "fill_time": row.open_time + seconds,
                "exit_time": exit_time,
                "exit_price": exit_price,
            })
    return trades


def refresh() -> int:
    """Recalcula os gatilhos dos seis estratégias e grava. Devolve quantas operações existem."""
    now = int(time.time())
    trades: list[dict[str, Any]] = []
    for symbol, timeframe in PAIRS:
        trades.extend(_trades_for_pair(symbol, timeframe, _closed_rows(symbol, timeframe, now)))

    with SessionLocal() as db:
        for t in trades:
            values = {**t, "updated_at": now}
            statement = insert(PaperStrategyTradeModel).values(**values)
            update = {k: statement.excluded[k] for k in values if k not in KEY}
            db.execute(statement.on_conflict_do_update(index_elements=list(KEY), set_=update))
        db.commit()
    return len(trades)


def list_trades() -> dict[str, Any]:
    """Operações do teste 70% desde o início, mais o acumulado em R líquido das fechadas."""
    with SessionLocal() as db:
        rows = db.execute(
            select(PaperStrategyTradeModel)
            .where(PaperStrategyTradeModel.trigger_time >= STARTED_AT)
            .order_by(PaperStrategyTradeModel.trigger_time.desc())
        ).scalars().all()

    trades = [
        {
            "id": r.id,
            "symbol": r.symbol,
            "timeframe": r.timeframe,
            "strategy": r.strategy,
            "trigger_time": r.trigger_time,
            "side": r.side,
            "score": r.score,
            "entry": r.entry,
            "stop": r.stop,
            "target": r.target,
            "status": r.status,
            "gross_r": r.gross_r,
            "net_r": r.net_r,
            "fill_time": r.fill_time,
            "exit_time": r.exit_time,
            "exit_price": r.exit_price,
        }
        for r in rows
    ]

    cumulative: list[dict[str, Any]] = []
    total = 0.0
    closed = sorted(
        (r for r in rows if r.status in CLOSED and r.net_r is not None),
        key=lambda r: r.trigger_time,
    )
    for r in closed:
        total += r.net_r
        cumulative.append({"time": r.exit_time or r.trigger_time, "r": round(total, 3)})
    return {"trades": trades, "cumulative": cumulative}
