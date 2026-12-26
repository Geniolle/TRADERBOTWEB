from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.api.v1.endpoints.simulation_sessions as endpoint_module
from app.services.simulation_service import advance_open_sessions
from app.storage.database import Base
from app.storage.models import CandleModel
from app.storage.repositories.simulation_repository import SimulationSessionRepository

import app.storage.models  # noqa: F401

STEP = timedelta(minutes=5)
TRIGGER = datetime(2026, 1, 1, 10, 0)


@pytest.fixture
def db_factory(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
    monkeypatch.setattr(endpoint_module, "SessionLocal", factory)
    return factory


def _candle(db, index: int, high: float, low: float, close: float) -> None:
    open_time = TRIGGER + STEP * index
    db.add(
        CandleModel(
            symbol="BTC/USDT",
            timeframe="5m",
            open_time=open_time,
            close_time=open_time + STEP,
            open=Decimal(str(close)),
            high=Decimal(str(high)),
            low=Decimal(str(low)),
            close=Decimal(str(close)),
            volume=Decimal("1"),
            source="test",
        )
    )


def _payload(**overrides) -> dict:
    body = {
        "strategy_key": "strategy-pullback",
        "symbol": "BTC/USDT",
        "timeframe": "5m",
        "side": "buy",
        "score": 90,
        "trigger_open_time": TRIGGER.isoformat(),
        "entry_price": 100.0,
        "stop_price": 95.0,
        "target_price": 110.0,
        "timeout_bars": 20,
        "context": {"summary": "teste"},
    }
    body.update(overrides)
    return body


def test_open_then_duplicate_then_monitor_to_target(db_factory):
    client = TestClient(_app())

    first = client.post("/simulation-sessions", json=_payload())
    assert first.status_code == 200
    assert first.json()["duplicate"] is False
    session_id = first.json()["session"]["id"]

    again = client.post("/simulation-sessions", json=_payload())
    assert again.json()["duplicate"] is True
    assert again.json()["session"]["id"] == session_id

    db = db_factory()
    try:
        _candle(db, 1, 102, 99, 101)
        _candle(db, 2, 111, 100, 109)
        db.commit()
        assert advance_open_sessions(db) == 1
        row = SimulationSessionRepository().get(db, session_id)
        assert row.status == "closed"
        assert row.outcome == "ALVO"
        assert float(row.close_price) == 110.0
        assert float(row.r_multiple) == 2.0
    finally:
        db.close()


def test_score_below_threshold_rejected(db_factory):
    client = TestClient(_app())
    response = client.post("/simulation-sessions", json=_payload(score=89))
    assert response.status_code == 422


def test_wrong_level_order_rejected(db_factory):
    client = TestClient(_app())
    response = client.post(
        "/simulation-sessions",
        json=_payload(stop_price=120.0),
    )
    assert response.status_code == 422


def _app():
    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(endpoint_module.router)
    return app
