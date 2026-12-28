"""Contador diário de créditos de API. Impede que um provider pago estoure o limite do plano."""

import threading
from datetime import UTC, datetime, timedelta

from app.storage.database import SessionLocal
from app.storage.models import ProviderUsageModel

_lock = threading.Lock()


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def seconds_until_reset() -> int:
    now = datetime.now(UTC)
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return int((midnight - now).total_seconds())


def used_today(provider: str) -> int:
    with SessionLocal() as db:
        row = db.get(ProviderUsageModel, (_today(), provider))
        return row.credits if row else 0


def try_consume(provider: str, cap: int, credits: int = 1) -> bool:
    """Gasta créditos só se ainda couberem no teto do dia. Falso = não fazer a chamada."""
    with _lock:
        with SessionLocal() as db:
            day = _today()
            row = db.get(ProviderUsageModel, (day, provider))
            if row is None:
                row = ProviderUsageModel(day=day, provider=provider, credits=0)
                db.add(row)
            if row.credits + credits > cap:
                return False
            row.credits += credits
            db.commit()
            return True
