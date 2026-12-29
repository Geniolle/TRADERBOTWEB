# G:\O meu disco\python\Trader-bot\app\storage\models.py

from datetime import datetime
from decimal import Decimal
from uuid import uuid4

from sqlalchemy import DateTime, Float, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.storage.database import Base


def generate_uuid() -> str:
    return str(uuid4())


class CandleModel(Base):
    __tablename__ = "candles"
    __table_args__ = (
        UniqueConstraint(
            "symbol",
            "timeframe",
            "open_time",
            "source",
            name="uq_candles_symbol_timeframe_open_time_source",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    asset_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)

    open_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    close_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)

    open: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    high: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    low: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    close: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    volume: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )

    source: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="unknown",
    )


class ProviderUsageModel(Base):
    """Créditos gastos por provider em cada dia UTC."""

    __tablename__ = "provider_usage"

    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    provider: Mapped[str] = mapped_column(String(50), primary_key=True)
    credits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class LabCandleModel(Base):
    """Histórico longo do laboratório. Separado de `candles`, que os Stage Tests leem inteira."""

    __tablename__ = "lab_candles"
    __table_args__ = {"sqlite_with_rowid": False}

    symbol: Mapped[str] = mapped_column(String(50), primary_key=True)
    timeframe: Mapped[str] = mapped_column(String(20), primary_key=True)
    open_time: Mapped[int] = mapped_column(Integer, primary_key=True)  # epoch em segundos UTC
    open: Mapped[float] = mapped_column(Float, nullable=False)
    high: Mapped[float] = mapped_column(Float, nullable=False)
    low: Mapped[float] = mapped_column(Float, nullable=False)
    close: Mapped[float] = mapped_column(Float, nullable=False)
    volume: Mapped[float] = mapped_column(Float, nullable=False)
    # Volume comprado a mercado (agressor). Binance informa; a Twelve Data não. Nulo = sem dado.
    taker_buy_volume: Mapped[float | None] = mapped_column(Float, nullable=True)


class StrategyRunModel(Base):
    __tablename__ = "strategy_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    strategy_key: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    strategy_config_id: Mapped[str] = mapped_column(String(100), nullable=False)
    mode: Mapped[str] = mapped_column(String(50), nullable=False)
    asset_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)

    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)

    status: Mapped[str] = mapped_column(String(50), nullable=False)
    total_candles_processed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_cases_opened: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_cases_closed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)


class StrategyCaseModel(Base):
    __tablename__ = "strategy_cases"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    run_id: Mapped[str] = mapped_column(String(36), nullable=False)
    strategy_config_id: Mapped[str] = mapped_column(String(100), nullable=False)
    asset_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)

    trigger_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    trigger_candle_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    entry_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    entry_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)

    target_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    invalidation_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    timeout_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)

    status: Mapped[str] = mapped_column(String(50), nullable=False)
    outcome: Mapped[str | None] = mapped_column(String(50), nullable=True)

    close_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)
    close_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 8), nullable=True)

    bars_to_resolution: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_favorable_excursion: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    max_adverse_excursion: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )

    metadata_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")


class StrategyMetricsModel(Base):
    __tablename__ = "strategy_metrics"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    run_id: Mapped[str] = mapped_column(String(36), nullable=False)

    total_cases: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_hits: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_fails: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_timeouts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    hit_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    fail_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    timeout_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )

    avg_bars_to_resolution: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    avg_time_to_resolution_seconds: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    avg_mfe: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )
    avg_mae: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
        default=Decimal("0"),
    )


# Compatibilidade com imports antigos do projeto
class SimulationSessionModel(Base):
    __tablename__ = "simulation_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    strategy_key: Mapped[str] = mapped_column(String(100), nullable=False)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)
    side: Mapped[str] = mapped_column(String(10), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    trigger_open_time: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    entry_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    stop_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    target_price: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    timeout_bars: Mapped[int] = mapped_column(Integer, nullable=False, default=20)

    status: Mapped[str] = mapped_column(String(20), nullable=False)
    outcome: Mapped[str | None] = mapped_column(String(20), nullable=True)
    bars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_candle_open_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)
    close_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=False), nullable=True)
    close_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 8), nullable=True)
    mfe: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False, default=0)
    mae: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False, default=0)
    r_multiple: Mapped[Decimal | None] = mapped_column(Numeric(18, 8), nullable=True)

    context_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=False), nullable=False)


class PaperTradeModel(Base):
    """Operação simulada em tempo real. Nasce no gatilho do candidato e não envia ordem."""

    __tablename__ = "paper_trades"
    __table_args__ = (
        UniqueConstraint("symbol", "timeframe", "trigger_time", name="uq_paper_trade"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)
    trigger_time: Mapped[int] = mapped_column(Integer, nullable=False)  # epoch em segundos UTC
    side: Mapped[str] = mapped_column(String(10), nullable=False)
    entry: Mapped[float] = mapped_column(Float, nullable=False)
    stop: Mapped[float] = mapped_column(Float, nullable=False)
    target: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    gross_r: Mapped[float | None] = mapped_column(Float, nullable=True)
    net_r: Mapped[float | None] = mapped_column(Float, nullable=True)
    fill_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    exit_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    exit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    updated_at: Mapped[int] = mapped_column(Integer, nullable=False)


class PaperStrategyTradeModel(Base):
    """Operação simulada do teste 70%: uma das seis estratégias do painel com score ≥ 70. Não envia ordem."""

    __tablename__ = "paper_strategy_trades"
    __table_args__ = (
        UniqueConstraint("symbol", "timeframe", "strategy", "trigger_time", name="uq_paper_strategy_trade"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)
    strategy: Mapped[str] = mapped_column(String(40), nullable=False)
    trigger_time: Mapped[int] = mapped_column(Integer, nullable=False)  # epoch em segundos UTC, abertura do gatilho
    side: Mapped[str] = mapped_column(String(10), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    entry: Mapped[float] = mapped_column(Float, nullable=False)
    stop: Mapped[float] = mapped_column(Float, nullable=False)
    target: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    gross_r: Mapped[float | None] = mapped_column(Float, nullable=True)
    net_r: Mapped[float | None] = mapped_column(Float, nullable=True)
    fill_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    exit_time: Mapped[int | None] = mapped_column(Integer, nullable=True)
    exit_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    updated_at: Mapped[int] = mapped_column(Integer, nullable=False)


class PaperLearningBarModel(Base):
    """Uma vela de uma operação simulada, da vela de gatilho até o desfecho. Só para estudo; não envia ordem."""

    __tablename__ = "paper_learning_bars"
    __table_args__ = (
        UniqueConstraint(
            "symbol", "timeframe", "strategy", "trigger_time", "bar_time",
            name="uq_paper_learning_bar",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    symbol: Mapped[str] = mapped_column(String(50), nullable=False)
    timeframe: Mapped[str] = mapped_column(String(20), nullable=False)
    strategy: Mapped[str] = mapped_column(String(40), nullable=False)
    trigger_time: Mapped[int] = mapped_column(Integer, nullable=False)  # epoch, abertura da vela de gatilho
    bar_index: Mapped[int] = mapped_column(Integer, nullable=False)  # 0 = vela de gatilho (entrada)
    bar_time: Mapped[int] = mapped_column(Integer, nullable=False)  # epoch, abertura desta vela
    close: Mapped[float] = mapped_column(Float, nullable=False)
    high: Mapped[float] = mapped_column(Float, nullable=False)
    low: Mapped[float] = mapped_column(Float, nullable=False)
    volume: Mapped[float] = mapped_column(Float, nullable=False)
    r_close: Mapped[float] = mapped_column(Float, nullable=False)  # resultado bruto em R ao fechar esta vela
    mfe_r: Mapped[float] = mapped_column(Float, nullable=False)  # máximo favorável até aqui, em R
    mae_r: Mapped[float] = mapped_column(Float, nullable=False)  # máximo adverso até aqui, em R (negativo)
    rsi14: Mapped[float | None] = mapped_column(Float, nullable=True)
    adx14: Mapped[float | None] = mapped_column(Float, nullable=True)
    macd_hist: Mapped[float | None] = mapped_column(Float, nullable=True)
    vol_ratio: Mapped[float | None] = mapped_column(Float, nullable=True)  # volume / média de 20 velas
    ema9_above_ema21: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1 sim, 0 não
    close_above_ema200: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[int] = mapped_column(Integer, nullable=False)

Candle = CandleModel
StrategyRun = StrategyRunModel
StrategyCase = StrategyCaseModel
StrategyMetric = StrategyMetricsModel
StrategyMetrics = StrategyMetricsModel