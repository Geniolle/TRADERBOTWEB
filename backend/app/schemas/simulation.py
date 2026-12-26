# app/schemas/simulation.py

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class SimulationSessionCreate(BaseModel):
    strategy_key: str = Field(min_length=1, max_length=100)
    symbol: str = Field(min_length=1, max_length=50)
    timeframe: str = Field(min_length=1, max_length=20)
    side: str
    score: int = Field(ge=0, le=100)
    trigger_open_time: datetime
    entry_price: float = Field(gt=0)
    stop_price: float = Field(gt=0)
    target_price: float = Field(gt=0)
    timeout_bars: int = Field(default=20, ge=1, le=500)
    context: dict[str, Any] = Field(default_factory=dict)


class SimulationSessionCreated(BaseModel):
    duplicate: bool
    session: dict[str, Any]
