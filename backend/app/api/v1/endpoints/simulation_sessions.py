# app/api/v1/endpoints/simulation_sessions.py

from fastapi import APIRouter, HTTPException

from app.schemas.simulation import SimulationSessionCreate, SimulationSessionCreated
from app.services.simulation_service import (
    SimulationError,
    advance_open_sessions,
    create_session,
    serialize,
)
from app.storage.database import SessionLocal
from app.storage.repositories.simulation_repository import SimulationSessionRepository

router = APIRouter(prefix="/simulation-sessions", tags=["simulation-sessions"])


@router.post("", response_model=SimulationSessionCreated)
def open_session(body: SimulationSessionCreate) -> SimulationSessionCreated:
    db = SessionLocal()
    try:
        try:
            row, duplicate = create_session(db, body.model_dump())
        except SimulationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return SimulationSessionCreated(duplicate=duplicate, session=serialize(row))
    finally:
        db.close()


@router.get("")
def list_sessions(limit: int = 100) -> list[dict]:
    db = SessionLocal()
    try:
        rows = SimulationSessionRepository().list_recent(db, limit=min(max(limit, 1), 500))
        return [serialize(row) for row in rows]
    finally:
        db.close()


@router.get("/{session_id}")
def get_session(session_id: str) -> dict:
    db = SessionLocal()
    try:
        row = SimulationSessionRepository().get(db, session_id)
        if row is None:
            raise HTTPException(status_code=404, detail="sessão não encontrada")
        return serialize(row)
    finally:
        db.close()


@router.post("/advance")
def advance_now() -> dict:
    db = SessionLocal()
    try:
        return {"changed": advance_open_sessions(db)}
    finally:
        db.close()
