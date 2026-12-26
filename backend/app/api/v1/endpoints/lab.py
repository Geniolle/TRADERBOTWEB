from collections.abc import Callable
from typing import Annotated, Literal, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query

from app.lab import service
from app.lab.setups import Params

router = APIRouter(prefix="/lab", tags=["lab"])

T = TypeVar("T")


def _params(
    stop_atr: Annotated[float, Query(ge=0, le=5)] = 0.5,
    reward_risk: Annotated[float, Query(ge=0.2, le=10)] = 1.5,
    entry_bars: Annotated[int, Query(ge=1, le=50)] = 5,
    timeout_bars: Annotated[int, Query(ge=1, le=500)] = 20,
    fee_percent: Annotated[float, Query(ge=0, le=1)] = 0.1,
) -> Params:
    return Params(stop_atr, reward_risk, entry_bars, timeout_bars, fee_percent)


def _filters(filters: str = "") -> list[str]:
    return [item for item in filters.split(",") if item]


ParamsQuery = Annotated[Params, Depends(_params)]
FiltersQuery = Annotated[list[str], Depends(_filters)]


def _answer(action: Callable[[], T]) -> T:
    try:
        return action()
    except service.LabError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/options")
def options() -> dict:
    return service.options()


@router.get("/report")
def report(symbol: str, timeframe: str, strategy: str, params: ParamsQuery, filters: FiltersQuery) -> dict:
    return _answer(lambda: service.report(symbol, timeframe, strategy, params, filters))


@router.get("/robustness")
def robustness(symbol: str, timeframe: str, strategy: str, params: ParamsQuery, filters: FiltersQuery) -> dict:
    return _answer(lambda: service.robustness_report(symbol, timeframe, strategy, params, filters))


@router.get("/trades")
def trades(
    symbol: str,
    timeframe: str,
    strategy: str,
    params: ParamsQuery,
    filters: FiltersQuery,
    status: Literal["gain", "loss", "timeout", "not_filled", "open", "armed"] | None = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 25,
) -> dict:
    return _answer(
        lambda: service.list_trades(symbol, timeframe, strategy, params, filters, status, offset, limit)
    )


@router.get("/trades/{trade_id}")
def trade_chart(trade_id: int, symbol: str, timeframe: str, strategy: str, params: ParamsQuery) -> dict:
    return _answer(lambda: service.trade_chart(symbol, timeframe, strategy, params, trade_id))


@router.get("/live")
def live(symbol: str, timeframe: str, strategy: str = "pullback") -> dict:
    return _answer(lambda: service.live(symbol, timeframe, strategy))


@router.get("/compare")
def compare(symbol: str) -> list[dict]:
    return _answer(lambda: service.compare(symbol))
