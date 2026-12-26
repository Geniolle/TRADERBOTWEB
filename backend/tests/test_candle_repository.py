from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from decimal import Decimal
from threading import Barrier

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models.domain.candle import Candle
from app.storage.database import Base
from app.storage.models import CandleModel
from app.storage.repositories.candle_repository import CandleRepository

START = datetime(2026, 1, 1)


def _candle(index: int = 0, close: str = "100", source: str = "binance") -> Candle:
    open_time = START + timedelta(minutes=5 * index)
    return Candle(
        symbol="BTC/USDT", timeframe="5m", open_time=open_time, close_time=open_time + timedelta(minutes=5),
        open=Decimal("100"), high=Decimal("200"), low=Decimal("50"), close=Decimal(close),
        volume=Decimal("1"), source=source,
    )


def _factory(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'candles.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    return engine, sessionmaker(bind=engine, autoflush=False)


def test_save_many_updates_existing_candle_and_keeps_last_duplicate(tmp_path):
    engine, factory = _factory(tmp_path)
    with factory() as db:
        CandleRepository().save_many(db, [_candle(close="100")])
        first = db.query(CandleModel).one()
        first_id = first.id
        CandleRepository().save_many(db, [_candle(close="110"), _candle(close="120"), _candle(source="outra")])
        CandleRepository().save_many(db, [])
        rows = {row.source: row for row in db.query(CandleModel)}
        assert set(rows) == {"binance", "outra"}
        assert rows["binance"].id == first_id
        assert rows["binance"].close == Decimal("120")
    engine.dispose()


def test_save_many_accepts_simultaneous_writes_of_the_same_candles(tmp_path):
    engine, factory = _factory(tmp_path)
    workers, rounds, size = 4, 15, 40
    barrier = Barrier(workers)

    def save(_):
        for turn in range(rounds):
            barrier.wait(timeout=5)
            with factory() as db:
                CandleRepository().save_many(db, [_candle(turn * size + i) for i in range(size)])

    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(save, range(workers)))
    with factory() as db:
        assert db.query(CandleModel).count() == rounds * size
    engine.dispose()
