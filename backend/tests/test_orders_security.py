from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.api.v1.endpoints.orders as orders_module
from app.api.v1.endpoints.orders import router
from app.registry.strategy_registry import build_strategy_registry
from app.schemas.order import BinanceSpotOrderRequest
from app.services.binance_execution_service import (
    BinanceOrderValidationError,
    BinanceSpotExecutionService,
)
from app.services.stage_tests_service import build_stage_test_command


class _Settings:
    def __init__(self, token: str) -> None:
        self.orders_api_token = token


def _client(monkeypatch, token: str) -> TestClient:
    monkeypatch.setattr(orders_module, "get_settings", lambda: _Settings(token))
    api = FastAPI()
    api.include_router(router, prefix="/api/v1")
    return TestClient(api)


def _service(base_url: str, require_testnet: bool = True) -> BinanceSpotExecutionService:
    svc = BinanceSpotExecutionService.__new__(BinanceSpotExecutionService)
    svc.api_key = "k"
    svc.api_secret = "s"
    svc.base_url = base_url
    svc.recv_window_ms = 5000
    svc.timeout_seconds = 5
    svc.require_testnet = require_testnet
    return svc


def test_orders_route_refused_without_token_when_unset(monkeypatch):
    client = _client(monkeypatch, token="")
    response = client.get("/api/v1/orders/binance/spot/all", params={"symbol": "BTCUSDT"})
    assert response.status_code == 503


def test_orders_route_refused_with_wrong_or_missing_token(monkeypatch):
    client = _client(monkeypatch, token="segredo-123")
    assert client.get("/api/v1/orders/binance/spot/all", params={"symbol": "BTCUSDT"}).status_code == 401
    wrong = client.get(
        "/api/v1/orders/binance/spot/all",
        params={"symbol": "BTCUSDT"},
        headers={"X-Orders-Token": "errado"},
    )
    assert wrong.status_code == 401


def test_testnet_check_uses_exact_host_not_substring():
    svc = _service("https://api.binance.com")
    assert svc._is_testnet_url("https://testnet.binance.vision") is True
    assert svc._is_testnet_url("https://demo-api.binance.com") is True
    assert svc._is_testnet_url("https://api.binance.com/?x=demo") is False
    assert svc._is_testnet_url("https://api.binance.com/testnet") is False
    assert svc._is_testnet_url("http://testnet.binance.vision") is False


def test_mainnet_order_refused_before_any_network_call():
    svc = _service("https://api.binance.com", require_testnet=True)
    request = BinanceSpotOrderRequest(
        symbol="BTCUSDT", side="BUY", type="MARKET", quoteOrderQty=10, testMode=False
    )
    try:
        svc.place_spot_order(request)
    except BinanceOrderValidationError:
        return
    raise AssertionError("mainnet order was not refused")


def test_extra_args_only_accept_strategy_parameters():
    ok = build_stage_test_command("BTCUSDT", "1h", "pullback", ["--rsi-period", "14"])
    assert "--rsi-period" in ok

    try:
        build_stage_test_command("BTCUSDT", "1h", "pullback", ["--symbol", "ETHUSDT"])
    except ValueError:
        pass
    else:
        raise AssertionError("--symbol override was accepted")


def test_ff_fd_is_registered():
    assert build_strategy_registry().has("ff_fd")
