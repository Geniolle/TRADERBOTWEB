# app/stage_tests/strategy_mapper.py
# Utilizado por:
# - app/stage_tests/runner.py
# - POST /api/v1/stage-tests/run

from __future__ import annotations

from functools import lru_cache
from typing import Any

from app.core.settings import get_settings


STAGE_TEST_STRATEGY_MAPPING: dict[str, str] = {
    "pullback": "rsi_reversal",
    "ema_cross": "ema_cross",
    "volatility_breakout": "bollinger_walk_the_band",
    "range_breakout": "bollinger_walk_the_band",
    "mean_reversion": "bollinger_reversal",
    "fade": "rsi_reversal",
    "ff_fd": "ff_fd",
}

STAGE_TEST_DEFAULT_PARAMETERS: dict[str, dict[str, Any]] = {
    "pullback": {
        "rsi_period": 14,
        "oversold_level": 40,
        "target_percent": 0.15,
        "stop_percent": 0.10,
        "timeout_bars": 12,
    },
    "ema_cross": {
        "ema_short_period": 9,
        "ema_long_period": 21,
        "ema_trend_period": 200,
        "target_percent": 0.15,
        "stop_percent": 0.10,
        "timeout_bars": 12,
        "enable_extra_confirmation_filter": True,
        "validation_min_confirmation_score": 8,
        "validation_max_hard_blockers": 1,
        "validation_allowed_actions": "validar_entrada,aceitar_com_confirmacao",
        "enable_market_regime_filter": True,
        "require_ema200_slope_alignment": True,
        "validation_allow_unknown_ema200_slope": True,
        "enable_range_edge_chop_filter": True,
        "range_edge_min_adx": 18.3,
        "range_edge_block_when_adx_rising": False,
        "enable_trigger_quality_filter": True,
        "range_edge_min_trigger_body_ratio": 0.60,
        "range_edge_disallow_trigger_patterns": "balanced,doji,gravestone_doji,dragonfly_doji,spinning_top",
    },
    "volatility_breakout": {
        "bollinger_period": 20,
        "bollinger_stddev": 2,
        "atr_period": 14,
        "target_percent": 0.15,
        "stop_percent": 0.10,
        "timeout_bars": 12,
    },
    "range_breakout": {
        "atr_period": 14,
        "target_percent": 0.15,
        "stop_percent": 0.10,
        "timeout_bars": 12,
    },
    "mean_reversion": {
        "bollinger_period": 20,
        "bollinger_stddev": 2,
        "target_percent": 0.15,
        "stop_percent": 0.10,
        "timeout_bars": 12,
    },
    "fade": {
        "rsi_period": 14,
        "target_percent": 0.10,
        "stop_percent": 0.08,
        "timeout_bars": 8,
    },
}


def normalize_stage_test_strategy_key(stage_test_strategy_key: str) -> str:
    normalized = (stage_test_strategy_key or "").strip().lower()

    if not normalized:
        raise ValueError("Strategy vazia.")

    return normalized


def resolve_runtime_strategy_key(stage_test_strategy_key: str) -> str:
    normalized = normalize_stage_test_strategy_key(stage_test_strategy_key)
    runtime_key = STAGE_TEST_STRATEGY_MAPPING.get(normalized)

    if not runtime_key:
        raise ValueError(
            f"Strategy de Stage Test sem mapeamento: {stage_test_strategy_key}"
        )

    return runtime_key


def get_default_parameters(stage_test_strategy_key: str) -> dict[str, Any]:
    normalized = normalize_stage_test_strategy_key(stage_test_strategy_key)
    defaults = dict(STAGE_TEST_DEFAULT_PARAMETERS.get(normalized, {}))
    env_overrides = _get_stage_test_env_defaults().get(normalized, {})
    defaults.update(env_overrides)
    return defaults


@lru_cache
def _get_stage_test_env_defaults() -> dict[str, dict[str, Any]]:
    settings = get_settings()

    return {
        "pullback": {
            "rsi_period": int(settings.stage_test_pullback_rsi_period),
            "oversold_level": float(settings.stage_test_pullback_oversold_level),
            "target_percent": float(settings.stage_test_pullback_target_percent),
            "stop_percent": float(settings.stage_test_pullback_stop_percent),
            "timeout_bars": int(settings.stage_test_pullback_timeout_bars),
        },
        "ema_cross": {
            "ema_short_period": int(settings.stage_test_ema_short_period),
            "ema_long_period": int(settings.stage_test_ema_long_period),
            "ema_trend_period": int(settings.stage_test_ema_trend_period),
            "target_percent": float(settings.stage_test_ema_target_percent),
            "stop_percent": float(settings.stage_test_ema_stop_percent),
            "timeout_bars": int(settings.stage_test_ema_timeout_bars),
            "enable_extra_confirmation_filter": bool(
                settings.stage_test_ema_enable_extra_confirmation_filter
            ),
            "validation_min_confirmation_score": int(
                settings.stage_test_ema_validation_min_confirmation_score
            ),
            "validation_max_hard_blockers": int(
                settings.stage_test_ema_validation_max_hard_blockers
            ),
            "validation_allowed_actions": str(
                settings.stage_test_ema_validation_allowed_actions
            ),
            "enable_market_regime_filter": bool(
                settings.stage_test_ema_enable_market_regime_filter
            ),
            "require_ema200_slope_alignment": bool(
                settings.stage_test_ema_require_ema200_slope_alignment
            ),
            "validation_allow_unknown_ema200_slope": bool(
                settings.stage_test_ema_validation_allow_unknown_ema200_slope
            ),
            "enable_range_edge_chop_filter": bool(
                settings.stage_test_ema_enable_range_edge_chop_filter
            ),
            "range_edge_min_adx": float(settings.stage_test_ema_range_edge_min_adx),
            "range_edge_block_when_adx_rising": bool(
                settings.stage_test_ema_range_edge_block_when_adx_rising
            ),
            "enable_trigger_quality_filter": bool(
                settings.stage_test_ema_enable_trigger_quality_filter
            ),
            "range_edge_min_trigger_body_ratio": float(
                settings.stage_test_ema_range_edge_min_trigger_body_ratio
            ),
            "range_edge_disallow_trigger_patterns": str(
                settings.stage_test_ema_range_edge_disallow_trigger_patterns
            ),
        },
    }
