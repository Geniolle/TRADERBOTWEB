from fastapi import APIRouter

from app.lab import learning, paper, paper70

router = APIRouter(prefix="/paper", tags=["paper"])


@router.get("/trades")
def trades() -> dict:
    candidate = paper.list_trades()
    strategies = paper70.list_trades()
    return {
        **candidate,
        "strategy_trades": strategies["trades"],
        "strategy_cumulative": strategies["cumulative"],
    }


@router.get("/learning/bars")
def learning_bars(symbol: str, timeframe: str) -> list[dict]:
    return learning.bars_for_pair(symbol, timeframe)


@router.get("/learning/pullback")
def learning_pullback() -> dict:
    return learning.report()
