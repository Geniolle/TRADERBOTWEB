"""Mantém o histórico de velas fechadas da Binance para o laboratório."""

from __future__ import annotations

import time
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.sqlite import insert

from app.core.logging import get_logger
from app.core.settings import get_settings
from app.providers.binance import BinanceProvider
from app.providers.twelvedata import PAGE_BARS, TwelveDataProvider
from app.storage.database import SessionLocal
from app.storage.models import LabCandleModel

logger = get_logger(__name__)

SYMBOLS = ("BTC/USDT", "ETH/USDT", "EUR/USD")
# Estes vêm da Twelve Data. Ela tem limite diário: uma consulta por hora e tempo gráfico.
TWELVEDATA_SYMBOLS = frozenset({"EUR/USD"})
TD_REFRESH_SECONDS = 3600
# A Twelve Data não tem 3m. Sem isto, o sync tenta e falha a cada hora.
TD_UNSUPPORTED = frozenset({"3m"})
TD_THROTTLE_SECONDS = 10  # plano gratuito: 8 por minuto; 10 s deixa margem (6 por minuto)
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
_td_last_sync: dict[tuple[str, str], float] = {}


def ensure_schema(engine) -> None:
    """create_all não altera tabela que já existe. Acrescenta a coluna nova se ela faltar."""
    with engine.begin() as conn:
        columns = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(lab_candles)")}
        if columns and "taker_buy_volume" not in columns:
            conn.exec_driver_sql("ALTER TABLE lab_candles ADD COLUMN taker_buy_volume FLOAT")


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
            "taker_buy_volume": float(item[9]) if len(item) > 9 else None,
        }
        for item in page
        if item[0] // 1000 + step + CLOSE_MARGIN_SECONDS <= now
    ]


def _utc(epoch: int) -> datetime:
    return datetime.fromtimestamp(epoch, UTC).replace(tzinfo=None)


def _epoch(value: datetime) -> int:
    return int(value.replace(tzinfo=UTC).timestamp())


def sync_series_twelvedata(provider: TwelveDataProvider, symbol: str, timeframe: str) -> int:
    """Baixa o que falta pela Twelve Data, uma página de até 5000 velas por consulta."""
    step = TIMEFRAMES[timeframe]
    now = time.time()
    last = last_open_time(symbol, timeframe)
    cursor = last + step if last is not None else int(now) - HISTORY_DAYS[timeframe] * 86400
    saved = 0
    while cursor + step + CLOSE_MARGIN_SECONDS <= now:
        # A Twelve Data devolve as ÚLTIMAS velas até o end_date: a janela tem que caber numa página.
        page_end = min(now, cursor + PAGE_BARS * step)
        page = provider.fetch_page(symbol, timeframe, _utc(cursor), _utc(int(page_end)))
        time.sleep(TD_THROTTLE_SECONDS)
        if not page:
            # Sem velas nesta janela, por exemplo fim de semana no forex. Pula a janela.
            cursor += step * PAGE_BARS
            continue
        rows = [
            {
                "symbol": symbol,
                "timeframe": timeframe,
                "open_time": _epoch(candle.open_time),
                "open": float(candle.open),
                "high": float(candle.high),
                "low": float(candle.low),
                "close": float(candle.close),
                "volume": float(candle.volume),
                "taker_buy_volume": None,  # a Twelve Data não separa compra de venda
            }
            for candle in page
            if _epoch(candle.open_time) + step + CLOSE_MARGIN_SECONDS <= now
        ]
        if rows:
            with SessionLocal() as db:
                db.execute(insert(LabCandleModel).on_conflict_do_nothing(), rows)
                db.commit()
            saved += len(rows)
        cursor = max(cursor + step, _epoch(page[-1].open_time) + step)
    return saved


def _sync_twelvedata_if_due(symbol: str, timeframe: str) -> int:
    if not get_settings().twelvedata_api_key:
        return 0
    key = (symbol, timeframe)
    now = time.time()
    if now - _td_last_sync.get(key, 0.0) < TD_REFRESH_SECONDS:
        return 0
    _td_last_sync[key] = now
    return sync_series_twelvedata(TwelveDataProvider(), symbol, timeframe)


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


def _refresh_paper_trades() -> None:
    # Import local: o módulo de operações simuladas depende do serviço do laboratório, que depende deste arquivo.
    try:
        from app.lab import paper

        paper.refresh()
        from app.lab import paper70

        paper70.refresh()
        from app.lab import learning

        learning.refresh()
    except Exception:
        logger.exception("[PAPER] Falha ao atualizar operações simuladas")


def run_sync_loop() -> None:
    provider = BinanceProvider()
    while True:
        for symbol in SYMBOLS:
            for timeframe in TIMEFRAMES:
                try:
                    if symbol in TWELVEDATA_SYMBOLS:
                        if timeframe in TD_UNSUPPORTED:
                            continue
                        saved = _sync_twelvedata_if_due(symbol, timeframe)
                    else:
                        saved = sync_series(provider, symbol, timeframe)
                    if saved > 1:
                        logger.info("[LAB] %s %s: %s velas gravadas", symbol, timeframe, saved)
                except Exception:
                    logger.exception("[LAB] Falha ao sincronizar %s %s", symbol, timeframe)
        _refresh_paper_trades()
        time.sleep(POLL_SECONDS)
