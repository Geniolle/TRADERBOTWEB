from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = Field(default="Market Research Lab")
    app_env: str = Field(default="development")
    app_debug: bool = Field(default=True)
    app_host: str = Field(default="0.0.0.0")
    app_port: int = Field(default=8000)

    log_level: str = Field(default="INFO")
    timezone: str = Field(default="UTC")

    market_data_provider: str = Field(default="mock")

    twelvedata_api_key: str = Field(default="")
    twelvedata_base_url: str = Field(default="https://api.twelvedata.com")

    binance_api_key: str = Field(default="")
    binance_api_secret: str = Field(default="")
    binance_base_url: str = Field(default="https://api.binance.com")
    lab_sync_enabled: bool = Field(default=True)
    binance_trading_api_key: str = Field(default="")
    binance_trading_api_secret: str = Field(default="")
    binance_trading_base_url: str = Field(default="https://testnet.binance.vision")
    binance_trading_recv_window_ms: int = Field(default=5000)
    binance_trading_timeout_seconds: int = Field(default=30)
    binance_trading_require_testnet: bool = Field(default=True)
    orders_api_token: str = Field(default="")

    database_url: str = Field(default="sqlite:///./market_research_lab.db")
    stage_test_run_command: str = Field(default="python -m app.stage_tests.runner")
    stage_test_pullback_rsi_period: int = Field(default=14)
    stage_test_pullback_oversold_level: float = Field(default=40.0)
    stage_test_pullback_target_percent: float = Field(default=0.15)
    stage_test_pullback_stop_percent: float = Field(default=0.10)
    stage_test_pullback_timeout_bars: int = Field(default=12)
    stage_test_ema_short_period: int = Field(default=9)
    stage_test_ema_long_period: int = Field(default=21)
    stage_test_ema_trend_period: int = Field(default=200)
    stage_test_ema_target_percent: float = Field(default=0.15)
    stage_test_ema_stop_percent: float = Field(default=0.10)
    stage_test_ema_timeout_bars: int = Field(default=12)
    stage_test_ema_enable_extra_confirmation_filter: bool = Field(default=True)
    stage_test_ema_validation_min_confirmation_score: int = Field(default=8)
    stage_test_ema_validation_max_hard_blockers: int = Field(default=1)
    stage_test_ema_validation_allowed_actions: str = Field(
        default="validar_entrada,aceitar_com_confirmacao"
    )
    stage_test_ema_enable_market_regime_filter: bool = Field(default=True)
    stage_test_ema_require_ema200_slope_alignment: bool = Field(default=True)
    stage_test_ema_validation_allow_unknown_ema200_slope: bool = Field(default=True)
    stage_test_ema_enable_range_edge_chop_filter: bool = Field(default=True)
    stage_test_ema_range_edge_min_adx: float = Field(default=18.3)
    stage_test_ema_range_edge_block_when_adx_rising: bool = Field(default=False)
    stage_test_ema_enable_trigger_quality_filter: bool = Field(default=True)
    stage_test_ema_range_edge_min_trigger_body_ratio: float = Field(default=0.60)
    stage_test_ema_range_edge_disallow_trigger_patterns: str = Field(
        default="balanced,doji,gravestone_doji,dragonfly_doji,spinning_top"
    )
    stage_test_auto_order_enabled: bool = Field(default=False)
    stage_test_auto_order_min_confirmation_score: float = Field(default=95.0)
    stage_test_auto_order_max_orders_per_run: int = Field(default=1)
    stage_test_auto_order_quote_order_qty: float = Field(default=20.0)
    stage_test_auto_order_test_mode: bool = Field(default=True)
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173"
    )

    candle_cache_enabled: bool = Field(default=True)
    candle_cache_sync_on_read: bool = Field(default=True)
    candle_cache_reconcile_bars: int = Field(default=2)

    candles_bootstrap_limit_intraday: int = Field(default=500)
    candles_bootstrap_limit_daily: int = Field(default=120)
    candles_gap_fill_max_bars: int = Field(default=5000)
    provider_quota_cooldown_minutes: int = Field(default=60)
    # Plano gratuito da Twelve Data: 800 créditos por dia. Deixamos folga para teste manual.
    twelvedata_daily_credit_cap: int = Field(default=700)

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    def cors_origins_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
