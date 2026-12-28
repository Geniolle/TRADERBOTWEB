from fastapi import APIRouter

from app.lab import paper

router = APIRouter(prefix="/paper", tags=["paper"])


@router.get("/trades")
def trades() -> dict:
    return paper.list_trades()
