"""Mantém 12 meses de velas fechadas da Binance para o laboratório."""

from __future__ import annotations

import time

from sqlalchemy import func, select
from sqlalchemy.dialects.sqlite import insert

from app.core.logging import get_logger
from app.providers.binance import BinanceProvider
from app.storage.database import SessionLocal
from app.storage.models import LabCandleModel

logger = get_logger(__name__)

SYMBOLS = ("BTC/USDT", "ETH/USDT")
TIMEFRAMES = {"5m": 300, "15m": 900, "1h": 3600}
HISTORY_SECONDS = 365 * 86400
CLOSE_MARGIN_SECONDS = 2
POLL_SECONDS = 10


def last_open_time(symbol: str, timeframe: str) -> int | None:
    with SessionLocal() as db:
        return db.scalar(
            select(func.max(LabCandleModel.open_time)).where(
                LabCandleModel.symbol == symbol,
                LabCandleModel.timeframe == timeframe,
            )
        )


def closed_rows(symbol: str, timeframe: str, page: list, now: float) -> list[dict]:
    """Só velas fechadas: a vela em formação ainda muda e estragaria o teste."""
    step = TIMEFRAMES[timeframe]
    return [
        {
            "symbol": symbol,
            "timeframe": timeframe,
            "open_time": item[0] // 1000,
            "open": float(item[1]),
            "high": float(item[2]),
            "low": float(item[3]),
            "close": float(item[4]),
            "volume": float(item[5]),
        }
        for item in page
        if item[0] // 1000 + step + CLOSE_MARGIN_SECONDS <= now
    ]


def sync_series(provider: BinanceProvider, symbol: str, timeframe: str) -> int:
    """Baixa o que falta. Grava página a página, então retoma de onde parou."""
    now = time.time()
    step = TIMEFRAMES[timeframe]
    last = last_open_time(symbol, timeframe)
    start = last + step if last is not None else int(now) - HISTORY_SECONDS
    if start + step + CLOSE_MARGIN_SECONDS > now:
        return 0

    saved = 0
    pages = provider.iter_kline_pages(symbol.replace("/", ""), timeframe, start * 1000, int(now * 1000))
    for page in pages:
        rows = closed_rows(symbol, timeframe, page, now)
        if rows:
            with SessionLocal() as db:
                db.execute(insert(LabCandleModel).on_conflict_do_nothing(), rows)
                db.commit()
            saved += len(rows)
    return saved


def run_sync_loop() -> None:
    provider = BinanceProvider()
    while True:
        for symbol in SYMBOLS:
            for timeframe in TIMEFRAMES:
                try:
                    saved = sync_series(provider, symbol, timeframe)
                    if saved > 1:
                        logger.info("[LAB] %s %s: %s velas gravadas", symbol, timeframe, saved)
                except Exception:
                    logger.exception("[LAB] Falha ao sincronizar %s %s", symbol, timeframe)
        time.sleep(POLL_SECONDS)
