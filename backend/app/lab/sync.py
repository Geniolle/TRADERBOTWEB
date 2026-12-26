"""Mantém o histórico de velas fechadas da Binance para o laboratório."""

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
TIMEFRAMES = {
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400,
}
# Tempos curtos: menos dias, porque a série inteira é recalculada a cada vela nova.
# Tempos longos: mais anos, senão sobram poucas operações para medir.
HISTORY_DAYS = {
    "1m": 90, "3m": 180, "5m": 365, "15m": 365, "30m": 365, "1h": 365, "4h": 4 * 365, "1d": 10 * 365,
}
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
    start = last + step if last is not None else int(now) - HISTORY_DAYS[timeframe] * 86400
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
