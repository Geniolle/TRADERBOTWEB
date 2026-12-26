# G:\O meu disco\python\Trader-bot\app\storage\repositories\candle_repository.py

from sqlalchemy.dialects.sqlite import insert

from app.models.domain.candle import Candle
from app.storage.models import CandleModel

_KEY = ("symbol", "timeframe", "open_time", "source")
_VALUES = ("asset_id", "close_time", "open", "high", "low", "close", "volume")


def _normalize_symbol(value: str) -> str:
    return value.strip().upper()


def _normalize_timeframe(value: str) -> str:
    return value.strip().lower()


def _normalize_source(value: str | None) -> str:
    normalized = (value or "unknown").strip().lower()
    return normalized or "unknown"


class CandleRepository:
    def save_many(self, session, candles: list[Candle]) -> None:
        """Insere ou atualiza em um só comando: pedidos simultâneos podem gravar a mesma vela."""
        rows: dict[tuple, dict] = {}
        for candle in candles:
            row = {
                "asset_id": candle.asset_id,
                "symbol": _normalize_symbol(candle.symbol),
                "timeframe": _normalize_timeframe(candle.timeframe),
                "open_time": candle.open_time,
                "close_time": candle.close_time,
                "open": candle.open,
                "high": candle.high,
                "low": candle.low,
                "close": candle.close,
                "volume": candle.volume,
                "source": _normalize_source(candle.source),
            }
            rows[tuple(row[name] for name in _KEY)] = row
        if not rows:
            return

        statement = insert(CandleModel)
        statement = statement.on_conflict_do_update(
            index_elements=_KEY,
            set_={name: statement.excluded[name] for name in _VALUES},
        )
        session.execute(statement, list(rows.values()))
        session.commit()

    def get_latest(self, session, symbol: str, timeframe: str, source: str | None = None) -> CandleModel | None:
        normalized_source = _normalize_source(source)

        return (
            session.query(CandleModel)
            .filter(
                CandleModel.symbol == _normalize_symbol(symbol),
                CandleModel.timeframe == _normalize_timeframe(timeframe),
                CandleModel.source == normalized_source,
            )
            .order_by(CandleModel.open_time.desc(), CandleModel.id.desc())
            .first()
        )