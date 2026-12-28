from fastapi import APIRouter

from app.lab import paper, paper70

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
