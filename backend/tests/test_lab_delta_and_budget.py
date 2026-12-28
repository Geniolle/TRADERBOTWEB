from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.lab import sync
from app.lab.analysis import FILTERS
from app.lab.engine import snapshot
from app.lab.indicators import Candles, Market
from app.models.domain.candle import Candle
from app.providers import quota
from app.providers.quota import try_consume, used_today
from app.providers.twelvedata import ProviderQuotaExceededError, TwelveDataProvider, PAGE_BARS
from app.storage.database import Base
from app.storage.models import LabCandleModel, ProviderUsageModel


@pytest.fixture
def db_factory(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'lab.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, autoflush=False)
    monkeypatch.setattr(quota, "SessionLocal", factory)
    monkeypatch.setattr(sync, "SessionLocal", factory)
    return factory


def _series(count: int, taker_ratio: float | None) -> Candles:
    rows = []
    for index in range(count):
        price = 100 + index * 0.1
        volume = 10.0
        rows.append((1_700_000_000 + index * 3600, price, price + 1, price - 1, price + 0.5, volume,
                     None if taker_ratio is None else volume * taker_ratio))
    return Candles.from_rows(rows)


def test_taker_column_missing_from_rows_becomes_nan():
    candles = Candles.from_rows([(1, 1.0, 2.0, 0.5, 1.5, 3.0)])
    assert candles.taker_buy[0] != candles.taker_buy[0]  # nan


def test_delta_is_positive_for_buy_side_and_negative_for_sell_side():
    market = Market(_series(300, taker_ratio=1.0))  # todo volume comprado a mercado
    assert snapshot(market, 250, 1)["delta_favor"] == 1.0
    assert snapshot(market, 250, -1)["delta_favor"] == -1.0


def test_delta_is_none_without_taker_data():
    market = Market(_series(300, taker_ratio=None))
    assert snapshot(market, 250, 1)["delta_favor"] is None


def test_delta_filters_are_registered():
    assert {"delta_favor", "delta_against"} <= set(FILTERS)


def test_daily_budget_stops_at_cap(db_factory):
    assert try_consume("twelvedata", cap=2) is True
    assert try_consume("twelvedata", cap=2) is True
    assert try_consume("twelvedata", cap=2) is False
    assert used_today("twelvedata") == 2
    assert try_consume("binance", cap=1) is True  # contador separado por provider


def test_provider_refuses_call_when_budget_is_spent(monkeypatch, db_factory):
    from app.providers import twelvedata
    from app.core.settings import Settings

    monkeypatch.setattr(twelvedata, "get_settings", lambda: Settings(twelvedata_api_key="teste", twelvedata_daily_credit_cap=0))
    monkeypatch.setattr(TwelveDataProvider, "_cache", {})
    monkeypatch.setattr(TwelveDataProvider, "_cooldown_until", None)
    called = []
    monkeypatch.setattr(twelvedata, "urlopen", lambda *a, **k: called.append(1))

    with pytest.raises(ProviderQuotaExceededError, match="Limite diário interno"):
        TwelveDataProvider().fetch_page("EUR/USD", "1h", datetime(2026, 1, 1), datetime(2026, 1, 2))
    assert called == []


class _FakeTwelveData:
    """Gera velas de 1 hora sem fins de semana e respeita o limite de 5000 por página."""

    def __init__(self, start: datetime, end: datetime) -> None:
        self.start = start
        self.end = end
        self.calls = 0

    def fetch_page(self, symbol, timeframe, start_at, end_at):
        self.calls += 1
        bar = timedelta(hours=1)
        first = max(self.start, start_at.replace(minute=0, second=0, microsecond=0))
        out = []
        current = first
        while current <= min(self.end, end_at) and len(out) < PAGE_BARS:
            out.append(Candle(symbol=symbol, timeframe="1h", open_time=current, close_time=current + bar,
                              open=Decimal("1.1"), high=Decimal("1.2"), low=Decimal("1.0"),
                              close=Decimal("1.15"), volume=Decimal("0"), source="twelvedata"))
            current += bar
        return out


def test_forex_history_is_paged_and_saved_without_taker_volume(monkeypatch, db_factory):
    monkeypatch.setattr(sync.time, "sleep", lambda seconds: None)
    now = datetime.now(UTC).replace(tzinfo=None)
    start = now - timedelta(days=sync.HISTORY_DAYS["1h"])
    fake = _FakeTwelveData(start, now)

    saved = sync.sync_series_twelvedata(fake, "EUR/USD", "1h")

    assert saved > 8000  # um ano de velas de 1 hora
    assert fake.calls <= 4  # poucas consultas: a página de 5000 cobre o período
    with db_factory() as db:
        rows = db.query(LabCandleModel).filter(LabCandleModel.symbol == "EUR/USD").all()
        assert len(rows) == saved
        assert all(row.taker_buy_volume is None for row in rows)


def test_schema_upgrade_adds_taker_column_once(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "CREATE TABLE lab_candles (symbol VARCHAR(50), timeframe VARCHAR(20), open_time INTEGER,"
            " open FLOAT, high FLOAT, low FLOAT, close FLOAT, volume FLOAT,"
            " PRIMARY KEY (symbol, timeframe, open_time))"
        )
    sync.ensure_schema(engine)
    sync.ensure_schema(engine)  # segunda vez não pode quebrar
    with engine.connect() as conn:
        columns = [row[1] for row in conn.exec_driver_sql("PRAGMA table_info(lab_candles)")]
    assert columns.count("taker_buy_volume") == 1


def test_forex_pages_cover_the_whole_history_not_just_the_latest(monkeypatch, db_factory):
    """A Twelve Data devolve as últimas velas até o end_date. Cada página precisa de uma janela própria."""
    monkeypatch.setattr(sync.time, "sleep", lambda seconds: None)
    now = datetime.now(UTC).replace(tzinfo=None)
    start = now - timedelta(days=sync.HISTORY_DAYS["1h"])

    class LatestOnly(_FakeTwelveData):
        def fetch_page(self, symbol, timeframe, start_at, end_at):
            # Imita a API: devolve as últimas velas da janela, no máximo a página.
            bars = super().fetch_page(symbol, timeframe, start_at, end_at)
            return bars[-PAGE_BARS:]

    saved = sync.sync_series_twelvedata(LatestOnly(start, now), "EUR/USD", "1h")
    assert saved > 8000
