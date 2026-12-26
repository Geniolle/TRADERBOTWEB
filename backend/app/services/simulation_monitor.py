# app/services/simulation_monitor.py
#
# Regras de uma sessão de simulação (sem tamanho de posição e sem taxas):
# - Começa nas velas fechadas depois da vela de gatilho.
# - Empate na mesma vela: STOP vence (leitura conservadora).
# - Timeout: fecha no close da última vela após `timeout_bars` velas.
# - MFE/MAE em pontos; resultado também em R (múltiplos do risco inicial).

from dataclasses import dataclass
from datetime import datetime

OUTCOME_ALVO = "ALVO"
OUTCOME_STOP = "STOP"
OUTCOME_TIMEOUT = "TIMEOUT"

SIDE_BUY = "buy"
SIDE_SELL = "sell"


@dataclass
class SimCandle:
    open_time: datetime
    close_time: datetime
    high: float
    low: float
    close: float


@dataclass
class SimState:
    side: str
    entry: float
    stop: float
    target: float
    timeout_bars: int
    bars: int = 0
    mfe: float = 0.0
    mae: float = 0.0
    outcome: str | None = None
    close_time: datetime | None = None
    close_price: float | None = None


def validate_levels(side: str, entry: float, stop: float, target: float) -> str | None:
    if side not in (SIDE_BUY, SIDE_SELL):
        return "side deve ser buy ou sell"
    if side == SIDE_BUY and not (stop < entry < target):
        return "compra exige stop < entrada < alvo"
    if side == SIDE_SELL and not (target < entry < stop):
        return "venda exige alvo < entrada < stop"
    return None


def advance(state: SimState, candles: list[SimCandle]) -> SimState:
    """Aplica velas fechadas, em ordem, até fechar a sessão."""
    for candle in candles:
        if state.outcome is not None:
            break

        state.bars += 1

        if state.side == SIDE_BUY:
            favorable = candle.high - state.entry
            adverse = state.entry - candle.low
            stop_hit = candle.low <= state.stop
            target_hit = candle.high >= state.target
        else:
            favorable = state.entry - candle.low
            adverse = candle.high - state.entry
            stop_hit = candle.high >= state.stop
            target_hit = candle.low <= state.target

        state.mfe = max(state.mfe, favorable)
        state.mae = max(state.mae, adverse)

        if stop_hit:
            _close(state, OUTCOME_STOP, state.stop, candle.close_time)
        elif target_hit:
            _close(state, OUTCOME_ALVO, state.target, candle.close_time)
        elif state.bars >= state.timeout_bars:
            _close(state, OUTCOME_TIMEOUT, candle.close, candle.close_time)

    return state


def _close(state: SimState, outcome: str, price: float, when: datetime) -> None:
    state.outcome = outcome
    state.close_price = price
    state.close_time = when


def r_multiple(state: SimState) -> float | None:
    if state.close_price is None:
        return None

    risk = abs(state.entry - state.stop)
    if risk == 0:
        return None

    move = state.close_price - state.entry
    if state.side == SIDE_SELL:
        move = -move
    return move / risk
