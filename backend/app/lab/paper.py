"""Operações simuladas em tempo real: o candidato validado grava cada gatilho. Não envia ordem."""

from __future__ import annotations

import time

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert

from app.lab import service
from app.lab.setups import Params
from app.storage.database import SessionLocal
from app.storage.models import PaperTradeModel

STRATEGY = "bollinger_walk_the_band"
REWARD_RISK = 2.5
FILTERS = ["weekday", "ema200_side", "cloud"]
PAIRS = (("BTC/USDT", "1h"), ("BTC/USDT", "4h"), ("ETH/USDT", "1h"), ("ETH/USDT", "4h"))
# Início do teste em tempo real (2026-12-28 12:38 UTC). Gatilhos antes disso não entram.
STARTED_AT = 1798461501
CLOSED = frozenset({"gain", "loss", "timeout"})
KEY = ("symbol", "timeframe", "trigger_time")


def refresh() -> int:
    """Recalcula o candidato e grava gatilhos novos e o estado dos antigos. Devolve quantos sinais achou."""
    found = []
    for symbol, timeframe in PAIRS:
        _, setups = service._setups(symbol, timeframe, STRATEGY, Params(reward_risk=REWARD_RISK))
        for trade in service.pick_trades(setups, FILTERS):
            if trade["trigger_time"] >= STARTED_AT:
                found.append((symbol, timeframe, trade))

    now = int(time.time())
    with SessionLocal() as db:
        for symbol, timeframe, t in found:
            values = {
                "symbol": symbol,
                "timeframe": timeframe,
                "trigger_time": t["trigger_time"],
                "side": t["side"],
                "entry": t["entry"],
                "stop": t["stop"],
                "target": t["target"],
                "status": t["status"],
                "gross_r": t["gross_r"],
                "net_r": t["net_r"],
                "fill_time": t["fill_time"],
                "exit_time": t["exit_time"],
                "exit_price": t["exit_price"],
                "updated_at": now,
            }
            statement = insert(PaperTradeModel).values(**values)
            update = {k: statement.excluded[k] for k in values if k not in KEY}
            db.execute(statement.on_conflict_do_update(index_elements=list(KEY), set_=update))
        db.commit()
    return len(found)


def list_trades() -> dict:
    """Operações desde o início do teste, mais o resultado acumulado das fechadas, em R líquido."""
    with SessionLocal() as db:
        rows = db.execute(
            select(PaperTradeModel)
            .where(PaperTradeModel.trigger_time >= STARTED_AT)
            .order_by(PaperTradeModel.trigger_time.desc())
        ).scalars().all()

    trades = [
        {
            "id": r.id,
            "symbol": r.symbol,
            "timeframe": r.timeframe,
            "trigger_time": r.trigger_time,
            "side": r.side,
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

    cumulative: list[dict] = []
    total = 0.0
    closed = sorted(
        (r for r in rows if r.status in CLOSED and r.net_r is not None),
        key=lambda r: r.trigger_time,
    )
    for r in closed:
        total += r.net_r
        cumulative.append({"time": r.exit_time or r.trigger_time, "r": round(total, 3)})

    return {
        "started_at": STARTED_AT,
        "strategy": STRATEGY,
        "reward_risk": REWARD_RISK,
        "pairs": [{"symbol": s, "timeframe": tf} for s, tf in PAIRS],
        "trades": trades,
        "cumulative": cumulative,
    }
