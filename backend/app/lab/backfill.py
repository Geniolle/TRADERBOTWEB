"""Preenche o volume comprado a mercado (taker) do histórico que já estava no laboratório.

Rodar uma vez depois da atualização: python -m app.lab.backfill
"""

import time

from sqlalchemy import func, select, text

from app.lab.sync import HISTORY_DAYS, SYMBOLS, TIMEFRAMES, TWELVEDATA_SYMBOLS
from app.providers.binance import BinanceProvider
from app.storage.database import SessionLocal
from app.storage.models import LabCandleModel

UPDATE = text(
    "UPDATE lab_candles SET taker_buy_volume = :taker "
    "WHERE symbol = :symbol AND timeframe = :timeframe AND open_time = :open_time"
)


def backfill() -> None:
    provider = BinanceProvider()
    now = int(time.time())
    for symbol in SYMBOLS:
        if symbol in TWELVEDATA_SYMBOLS:
            continue
        for timeframe in TIMEFRAMES:
            with SessionLocal() as db:
                first = db.scalar(
                    select(func.min(LabCandleModel.open_time)).where(
                        LabCandleModel.symbol == symbol,
                        LabCandleModel.timeframe == timeframe,
                    )
                )
            start = first or now - HISTORY_DAYS[timeframe] * 86400
            updated = 0
            for page in provider.iter_kline_pages(symbol.replace("/", ""), timeframe, start * 1000, now * 1000):
                params = [
                    {"taker": float(item[9]), "symbol": symbol, "timeframe": timeframe, "open_time": item[0] // 1000}
                    for item in page
                ]
                with SessionLocal() as db:
                    db.execute(UPDATE, params)
                    db.commit()
                updated += len(params)
            print(f"{symbol} {timeframe}: {updated} velas lidas", flush=True)


if __name__ == "__main__":
    backfill()
