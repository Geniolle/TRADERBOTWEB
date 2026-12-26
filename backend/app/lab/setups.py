"""Regras de gatilho de cada estratégia.

Cada gerador percorre as velas em ordem e devolve o setup no fechamento da vela
de gatilho. Entrada, stop e alvo ficam congelados nesse momento.
Os indicadores que não fazem parte da regra não filtram nada: são só medidos.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from dataclasses import dataclass
from typing import Literal

from app.lab.indicators import Market

# EMA 200 e média do ATR precisam deste histórico antes do primeiro setup.
WARMUP = 220

# Reentrada na banda: stop mais perto que isto da entrada é ruído. Um stop de um
# centavo faria a taxa valer milhares de vezes o risco e destruiria as médias.
MIN_RISK_ATR = 0.25

EntryMode = Literal["limit", "stop", "market"]


@dataclass(frozen=True, slots=True)
class Params:
    stop_atr: float = 0.5
    reward_risk: float = 1.5
    entry_bars: int = 5
    timeout_bars: int = 20
    fee_percent: float = 0.1


@dataclass(frozen=True, slots=True)
class Setup:
    index: int
    side: int  # 1 compra, -1 venda
    mode: EntryMode
    entry: float
    stop: float
    target: float
    zone: tuple[float, float] | None = None
    impulse: tuple[int, float, int, float] | None = None


def _impulse(m: Market, index: int, side: int) -> tuple[int, float, int, float]:
    """Movimento forte antes do recuo, dentro das 24 velas anteriores ao gatilho."""
    first = max(0, index - 24)
    ends = m.candles.high if side == 1 else m.candles.low
    starts = m.candles.low if side == 1 else m.candles.high
    end = max(range(first, index), key=lambda i: side * ends[i])
    start = min(range(first, end + 1), key=lambda i: side * starts[i])
    return start, starts[start], end, ends[end]


def pullback(m: Market, p: Params) -> Iterator[Setup]:
    """EMA 9/21 define a direção. O preço sai da zona, volta a tocá-la e rejeita."""
    c = m.candles
    side = 0
    away = False
    extreme = 0.0
    for i in range(WARMUP, len(c)):
        current = 1 if m.ema9[i] > m.ema21[i] else -1
        if current != side:
            side, away = current, False
        near = max(m.ema9[i], m.ema21[i]) if side == 1 else min(m.ema9[i], m.ema21[i])
        far = min(m.ema9[i], m.ema21[i]) if side == 1 else max(m.ema9[i], m.ema21[i])
        back, front = (c.low[i], c.high[i]) if side == 1 else (c.high[i], c.low[i])

        if side * (back - near) > 0:  # vela inteira fora da zona
            away, extreme = True, back
            continue
        if not away:
            continue
        extreme = side * min(side * extreme, side * back)
        if side * (front - far) < 0:  # atravessou a zona inteira
            away = False
            continue
        rejected = side * (c.close[i] - near) >= 0 or side * (c.close[i] - c.open[i]) > 0
        if not rejected:
            continue
        away = False
        stop = extreme - side * p.stop_atr * m.atr[i]
        risk = side * (near - stop)
        if risk <= 0:
            continue
        yield Setup(
            i, side, "limit", near, stop, near + side * risk * p.reward_risk,
            zone=(max(near, far), min(near, far)), impulse=_impulse(m, i, side),
        )


def ema_cross(m: Market, p: Params) -> Iterator[Setup]:
    """EMA 9 cruza a 21 e a vela seguinte confirma. Alvo 0,15% e stop 0,10%."""
    c = m.candles
    for i in range(WARMUP, len(c)):
        x = i - 1
        before, after = m.ema9[x - 1] - m.ema21[x - 1], m.ema9[x] - m.ema21[x]
        side = 1 if before <= 0 < after else -1 if before >= 0 > after else 0
        if not side:
            continue
        edge = c.high[x] if side == 1 else c.low[x]
        close = c.close[i]
        if all(side * (close - level) > 0 for level in (c.open[i], edge, m.ema9[x], m.ema21[x])):
            yield Setup(i, side, "market", close, close * (1 - side * 0.001), close * (1 + side * 0.0015))


def _band_reentry(m: Market) -> Iterator[tuple[int, int]]:
    c = m.candles
    for i in range(WARMUP, len(c)):
        if c.close[i - 1] < m.bb_lower[i - 1] and c.close[i] > m.bb_lower[i]:
            yield i, 1
        elif c.close[i - 1] > m.bb_upper[i - 1] and c.close[i] < m.bb_upper[i]:
            yield i, -1


def bollinger_reversal(m: Market, p: Params) -> Iterator[Setup]:
    """Fecha fora da banda e volta. Entra no rompimento da vela de confirmação."""
    c = m.candles
    for i, side in _band_reentry(m):
        entry, stop = (c.high[i], c.low[i]) if side == 1 else (c.low[i], c.high[i])
        if side * (m.bb_middle[i] - entry) > 0 and side * (entry - stop) >= MIN_RISK_ATR * m.atr[i] > 0:
            yield Setup(i, side, "stop", entry, stop, m.bb_middle[i])


def ff_fd(m: Market, p: Params) -> Iterator[Setup]:
    """Fecha fora, fecha dentro. Entra logo após a confirmação, alvo na banda média."""
    c = m.candles
    for i, side in _band_reentry(m):
        entry = c.close[i]
        stop = min(c.low[i - 1], c.low[i]) if side == 1 else max(c.high[i - 1], c.high[i])
        if side * (m.bb_middle[i] - entry) > 0 and side * (entry - stop) >= MIN_RISK_ATR * m.atr[i] > 0:
            yield Setup(i, side, "market", entry, stop, m.bb_middle[i])


def bollinger_walk(m: Market, p: Params) -> Iterator[Setup]:
    """Fecha além da banda e segue a favor. Stop na banda média."""
    c = m.candles
    for i in range(WARMUP, len(c)):
        close = c.close[i]
        side = 1 if close >= m.bb_upper[i] else -1 if close <= m.bb_lower[i] else 0
        risk = side * (close - m.bb_middle[i])
        if side and risk > 0:
            yield Setup(i, side, "market", close, m.bb_middle[i], close + side * risk * p.reward_risk)


def rsi_reversal(m: Market, p: Params) -> Iterator[Setup]:
    """RSI sai de sobrevenda (cruza 30 para cima). Só compra. Alvo 2% e stop 1%."""
    c = m.candles
    for i in range(WARMUP, len(c)):
        if m.rsi[i - 1] <= 30 < m.rsi[i]:
            yield Setup(i, 1, "market", c.close[i], c.close[i] * 0.99, c.close[i] * 1.02)


@dataclass(frozen=True, slots=True)
class LabStrategy:
    key: str
    name: str
    rule: str
    find: Callable[[Market, Params], Iterator[Setup]]
    params: tuple[str, ...] = ("entry_bars", "timeout_bars", "fee_percent")


STRATEGIES: dict[str, LabStrategy] = {
    item.key: item
    for item in (
        LabStrategy(
            "pullback", "Pullback",
            "A EMA 9/21 dá a direção. O preço se afasta das médias, volta, toca a zona e rejeita. A ordem fica na borda da zona.",
            pullback, ("stop_atr", "reward_risk", "entry_bars", "timeout_bars", "fee_percent"),
        ),
        LabStrategy(
            "ema_cross", "Cruzamento de médias",
            "A EMA 9 cruza a EMA 21 e a vela seguinte confirma. Alvo de 0,15% e stop de 0,10%.",
            ema_cross,
        ),
        LabStrategy(
            "bollinger_reversal", "Bollinger reversão",
            "Fecha fora da banda, volta para dentro e rompe a vela de confirmação. Alvo na banda média. Ignora stop a menos de 0,25 ATR da entrada.",
            bollinger_reversal,
        ),
        LabStrategy(
            "ff_fd", "FF/FD",
            "Fecha fora da banda, depois fecha dentro. Entra na vela seguinte. Alvo na banda média. Ignora stop a menos de 0,25 ATR da entrada.",
            ff_fd,
        ),
        LabStrategy(
            "bollinger_walk_the_band", "Bollinger a favor",
            "Fecha além da banda e segue o movimento. Stop na banda média.",
            bollinger_walk, ("reward_risk", "timeout_bars", "fee_percent"),
        ),
        LabStrategy(
            "rsi_reversal", "RSI reversão",
            "O RSI sai de sobrevenda, cruzando 30 para cima. Só compra. Alvo de 2% e stop de 1%.",
            rsi_reversal,
        ),
    )
}
