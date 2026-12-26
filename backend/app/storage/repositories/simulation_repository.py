# app/storage/repositories/simulation_repository.py

from app.storage.models import SimulationSessionModel


class SimulationSessionRepository:
    def find_open(
        self,
        session,
        symbol: str,
        timeframe: str,
        strategy_key: str,
        side: str,
    ) -> SimulationSessionModel | None:
        return (
            session.query(SimulationSessionModel)
            .filter(
                SimulationSessionModel.status == "open",
                SimulationSessionModel.symbol == symbol,
                SimulationSessionModel.timeframe == timeframe,
                SimulationSessionModel.strategy_key == strategy_key,
                SimulationSessionModel.side == side,
            )
            .first()
        )

    def find_by_trigger(
        self,
        session,
        symbol: str,
        timeframe: str,
        strategy_key: str,
        side: str,
        trigger_open_time,
    ) -> SimulationSessionModel | None:
        return (
            session.query(SimulationSessionModel)
            .filter(
                SimulationSessionModel.symbol == symbol,
                SimulationSessionModel.timeframe == timeframe,
                SimulationSessionModel.strategy_key == strategy_key,
                SimulationSessionModel.side == side,
                SimulationSessionModel.trigger_open_time == trigger_open_time,
            )
            .first()
        )

    def list_open(self, session) -> list[SimulationSessionModel]:
        return (
            session.query(SimulationSessionModel)
            .filter(SimulationSessionModel.status == "open")
            .all()
        )

    def list_recent(self, session, limit: int = 100) -> list[SimulationSessionModel]:
        return (
            session.query(SimulationSessionModel)
            .order_by(SimulationSessionModel.created_at.desc())
            .limit(limit)
            .all()
        )

    def get(self, session, session_id: str) -> SimulationSessionModel | None:
        return session.get(SimulationSessionModel, session_id)

    def add(self, session, row: SimulationSessionModel) -> SimulationSessionModel:
        session.add(row)
        session.commit()
        session.refresh(row)
        return row
