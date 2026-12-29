import io
import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import pytest

from app.api.v1.endpoints import ws
from app.core.settings import Settings
from app.providers import twelvedata
from app.providers.twelvedata import (
    REFRESH_INTERVAL,
    ProviderQuotaExceededError,
    TwelveDataProvider,
)


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _bar(open_time: datetime, close: str = "1.1") -> dict:
    return {
        "datetime": open_time.strftime("%Y-%m-%d %H:%M:%S"),
        "open": "1.1", "high": "1.2", "low": "1.0", "close": close,
    }


@pytest.fixture
def api(monkeypatch):
    """Troca a rede por uma resposta fixa e guarda os endereços consultados."""
    state = {"payload": {"values": []}, "urls": []}

    def fake_urlopen(request, timeout):
        state["urls"].append(request.full_url)
        return io.BytesIO(json.dumps(state["payload"]).encode())

    monkeypatch.setattr(twelvedata, "urlopen", fake_urlopen)
    monkeypatch.setattr(twelvedata, "get_settings", lambda: Settings(twelvedata_api_key="teste"))
    monkeypatch.setattr(TwelveDataProvider, "_cache", {})
    monkeypatch.setattr(TwelveDataProvider, "_cooldown_until", None)
    monkeypatch.setattr(twelvedata, "try_consume", lambda *args, **kwargs: True)
    return state


def _fetch(start: datetime, end: datetime, timeframe: str = "5m"):
    return TwelveDataProvider().get_historical_candles("EUR/USD", timeframe, start, end)


def test_datetime_is_the_open_time_and_request_is_utc(api):
    open_time = datetime(2026, 12, 21, 10, 0)
    api["payload"] = {"values": [_bar(open_time)]}

    candle = _fetch(open_time, open_time + timedelta(minutes=5))[0]

    assert candle.open_time == open_time
    assert candle.close_time == open_time + timedelta(minutes=5) - timedelta(milliseconds=1)
    assert parse_qs(urlparse(api["urls"][0]).query)["timezone"] == ["UTC"]


def test_live_requests_use_one_credit_per_refresh_interval(api):
    now = _now()
    api["payload"] = {"values": [_bar(now.replace(microsecond=0) - timedelta(minutes=1))]}
    for _ in range(5):
        assert len(_fetch(now - timedelta(minutes=30), _now())) == 1
    assert len(api["urls"]) == 1

    # Um período maior que o guardado precisa de nova consulta.
    _fetch(now - timedelta(hours=5), _now())
    assert len(api["urls"]) == 2

    TwelveDataProvider._cache[("EUR/USD", "5m")].fetched_at -= REFRESH_INTERVAL
    _fetch(now - timedelta(minutes=30), _now())
    assert len(api["urls"]) == 3


def test_old_period_does_not_replace_live_data(api):
    old = datetime(2026, 1, 5)
    _fetch(old, old + timedelta(days=1))
    _fetch(_now() - timedelta(hours=1), _now())
    assert len(api["urls"]) == 2


def test_closed_market_returns_no_candles(api):
    api["payload"] = {
        "status": "error", "code": 400,
        "message": "No data is available on the specified dates. Try setting different start/end dates.",
    }
    assert _fetch(_now() - timedelta(hours=1), _now()) == []


def test_api_error_is_not_repeated_on_every_poll(api):
    api["payload"] = {"status": "error", "code": 404, "message": "symbol not found"}
    for _ in range(3):
        with pytest.raises(ValueError, match="symbol not found"):
            _fetch(_now() - timedelta(hours=1), _now())
    assert len(api["urls"]) == 1


@pytest.mark.parametrize(
    ("message", "minutes"),
    [
        ("You have run out of API credits for the current minute.", 1),
        ("You have run out of API credits for the day.", 60),
    ],
)
def test_pause_matches_the_exhausted_limit(api, message, minutes):
    api["payload"] = {"status": "error", "code": 429, "message": message}
    with pytest.raises(ProviderQuotaExceededError):
        _fetch(_now() - timedelta(hours=1), _now())

    remaining = TwelveDataProvider._cooldown_until - _now()
    assert timedelta(minutes=minutes - 1) < remaining <= timedelta(minutes=minutes)


def test_three_minutes_is_not_supported(api):
    with pytest.raises(ValueError, match="Unsupported timeframe"):
        _fetch(_now() - timedelta(hours=1), _now(), "3m")
    assert api["urls"] == []


def test_live_tick_returns_bars_closed_since_last_refresh(api):
    current = _now().replace(second=0, microsecond=0)
    opens = [current - timedelta(minutes=index) for index in (3, 2, 1, 0)]
    api["payload"] = {"values": [_bar(item) for item in opens]}

    tick, previous = ws.try_build_live_tick("EUR/USD", "1m", "twelvedata")

    assert tick["open_time"] == opens[-1].isoformat()
    assert [candle.open_time for candle in previous] == opens[:-1]


def test_api_key_is_sent_as_query_parameter(api, monkeypatch):
    monkeypatch.setattr(
        twelvedata, "get_settings", lambda: Settings(twelvedata_api_key="chave-de-teste")
    )
    api["payload"] = {"values": []}
    _fetch(_now() - timedelta(hours=1), _now())
    assert parse_qs(urlparse(api["urls"][0]).query)["apikey"] == ["chave-de-teste"]
