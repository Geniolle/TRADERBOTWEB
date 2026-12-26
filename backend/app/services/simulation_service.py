# app/services/simulation_service.py

import json
from datetime import datetime, timedelta
from decimal import Decimal

from app.services.simulation_monitor import (
    SimCandle,
    SimState,
    advance,
    r_multiple,
    validate_levels,
)
from app.storage.models import SimulationSessionModel
from app.storage.repositories.candle_queries import CandleQueryRepository
from app.storage.repositories.simulation_repository import SimulationSessionRepository
from app.utils.datetime_utils import ensure_naive_utc

SCORE_THRESHOLD = 90


class SimulationError(ValueError):
    pass


def _dec(value: float | None) -> Decimal | None:
    if value is None:
        return None
    return Decimal(str(value))


def create_session(db, payload: dict) -> tuple[SimulationSessionModel, bool]:
    """Abre sessão. Retorna (linha, duplicado). Duplicado = já existe aberta igual."""
    if payload["score"] < SCORE_THRESHOLD:
        raise SimulationError(f"score abaixo de {SCORE_THRESHOLD}")

    error = validate_levels(
        payload["side"],
        payload["entry_price"],
        payload["stop_price"],
        payload["target_price"],
    )
    if error:
        raise SimulationError(error)

    repo = SimulationSessionRepository()
    trigger_time = ensure_naive_utc(payload["trigger_open_time"])
    key = {
        "symbol": payload["symbol"],
        "timeframe": payload["timeframe"],
        "strategy_key": payload["strategy_key"],
        "side": payload["side"],
    }

    existing = repo.find_open(db, **key)
    if existing is None:
        # Mesmo gatilho já virou sessão (aberta ou fechada): não reabre após reload.
        existing = repo.find_by_trigger(db, trigger_open_time=trigger_time, **key)
    if existing is not None:
        return existing, True

    now = ensure_naive_utc(datetime.utcnow())
    row = SimulationSessionModel(
        strategy_key=payload["strategy_key"],
        symbol=payload["symbol"],
        timeframe=payload["timeframe"],
        side=payload["side"],
        score=int(payload["score"]),
        trigger_open_time=trigger_time,
        entry_price=_dec(payload["entry_price"]),
        stop_price=_dec(payload["stop_price"]),
        target_price=_dec(payload["target_price"]),
        timeout_bars=int(payload["timeout_bars"]),
        status="open",
        outcome=None,
        bars=0,
        last_candle_open_time=None,
        mfe=Decimal("0"),
        mae=Decimal("0"),
        context_json=json.dumps(payload.get("context") or {}),
        created_at=now,
        updated_at=now,
    )
    return repo.add(db, row), False


def advance_open_sessions(db) -> int:
    """Aplica velas fechadas novas a todas as sessões abertas. Retorna quantas mudaram."""
    repo = SimulationSessionRepository()
    candle_repo = CandleQueryRepository()
    now = ensure_naive_utc(datetime.utcnow())
    changed = 0

    for row in repo.list_open(db):
        since = row.last_candle_open_time or row.trigger_open_time
        candles = candle_repo.list_by_symbol_timeframe_range(
            db,
            symbol=row.symbol,
            timeframe=row.timeframe,
            start_at=since + timedelta(seconds=1),
            end_at=now,
        )
        if not candles:
            continue

        state = SimState(
            side=row.side,
            entry=float(row.entry_price),
            stop=float(row.stop_price),
            target=float(row.target_price),
            timeout_bars=row.timeout_bars,
            bars=row.bars,
            mfe=float(row.mfe),
            mae=float(row.mae),
        )
        sim_candles = [
            SimCandle(
                open_time=c.open_time,
                close_time=c.close_time,
                high=float(c.high),
                low=float(c.low),
                close=float(c.close),
            )
            for c in candles
        ]

        before = (row.bars, row.status)
        advance(state, sim_candles)

        row.last_candle_open_time = candles[-1].open_time
        row.bars = state.bars
        row.mfe = _dec(state.mfe)
        row.mae = _dec(state.mae)
        row.updated_at = now

        if state.outcome is not None:
            row.status = "closed"
            row.outcome = state.outcome
            row.close_time = state.close_time
            row.close_price = _dec(state.close_price)
            row.r_multiple = _dec(r_multiple(state))

        if (row.bars, row.status) != before:
            changed += 1

    db.commit()
    return changed


def serialize(row: SimulationSessionModel) -> dict:
    return {
        "id": row.id,
        "strategy_key": row.strategy_key,
        "symbol": row.symbol,
        "timeframe": row.timeframe,
        "side": row.side,
        "score": row.score,
        "trigger_open_time": row.trigger_open_time,
        "entry_price": float(row.entry_price),
        "stop_price": float(row.stop_price),
        "target_price": float(row.target_price),
        "timeout_bars": row.timeout_bars,
        "status": row.status,
        "outcome": row.outcome,
        "bars": row.bars,
        "close_time": row.close_time,
        "close_price": float(row.close_price) if row.close_price is not None else None,
        "mfe": float(row.mfe),
        "mae": float(row.mae),
        "r_multiple": float(row.r_multiple) if row.r_multiple is not None else None,
        "context": json.loads(row.context_json or "{}"),
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }
