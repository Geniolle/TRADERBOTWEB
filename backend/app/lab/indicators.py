"""Séries de indicadores calculadas uma única vez (O(n)) sobre velas fechadas.

O valor na posição i usa apenas velas até i. Posições sem dados suficientes são NaN.
"""

from __future__ import annotations

from array import array
from collections import deque
from dataclasses import dataclass, field
from math import isnan, nan, sqrt
from typing import Sequence


@dataclass(slots=True)
class Candles:
    time: array  # abertura, epoch em segundos UTC
    open: array
    high: array
    low: array
    close: array
    volume: array
    taker_buy: array | None = None  # volume comprado a mercado; nan quando não há dado

    @classmethod
    def from_rows(cls, rows: Sequence[Sequence[float | None]]) -> "Candles":
        columns = list(zip(*rows)) if rows else [()] * 7
        taker = columns[6] if len(columns) > 6 else ()
        return cls(
            array("q", columns[0]),
            *(array("d", column) for column in columns[1:6]),
            array("d", (nan if value is None else value for value in (taker or (None,) * len(rows)))),
        )

    def __len__(self) -> int:
        return len(self.time)


def _nans(size: int) -> array:
    return array("d", [nan]) * size


def ema(values: Sequence[float], period: int) -> array:
    """EMA iniciada pela média simples. Ignora NaN no começo da série."""
    out = _nans(len(values))
    start = next((i for i, value in enumerate(values) if not isnan(value)), len(values))
    if len(values) - start < period:
        return out
    current = sum(values[start : start + period]) / period
    out[start + period - 1] = current
    factor = 2 / (period + 1)
    for i in range(start + period, len(values)):
        current += (values[i] - current) * factor
        out[i] = current
    return out


def sma(values: Sequence[float], period: int) -> array:
    out = _nans(len(values))
    start = next((i for i, value in enumerate(values) if not isnan(value)), len(values))
    total = 0.0
    for i in range(start, len(values)):
        total += values[i]
        if i - start >= period:
            total -= values[i - period]
        if i - start >= period - 1:
            out[i] = total / period
    return out


def rsi(closes: Sequence[float], period: int = 14) -> array:
    out = _nans(len(closes))
    gain = loss = 0.0
    for i in range(1, len(closes)):
        change = closes[i] - closes[i - 1]
        up, down = max(change, 0.0), max(-change, 0.0)
        if i <= period:
            gain += up / period
            loss += down / period
        else:
            gain = (gain * (period - 1) + up) / period
            loss = (loss * (period - 1) + down) / period
        if i >= period:
            total = gain + loss
            out[i] = 50.0 if total == 0 else 100 * gain / total
    return out


def atr_adx(candles: Candles, period: int = 14) -> tuple[array, array]:
    size = len(candles)
    atr_out, adx_out = _nans(size), _nans(size)
    tr_avg = plus = minus = dx_avg = 0.0
    high, low, close = candles.high, candles.low, candles.close
    for i in range(1, size):
        tr = max(high[i] - low[i], abs(high[i] - close[i - 1]), abs(low[i] - close[i - 1]))
        up, down = high[i] - high[i - 1], low[i - 1] - low[i]
        plus_dm = up if up > down and up > 0 else 0.0
        minus_dm = down if down > up and down > 0 else 0.0
        if i <= period:
            tr_avg += tr / period
            plus += plus_dm / period
            minus += minus_dm / period
        else:
            tr_avg = (tr_avg * (period - 1) + tr) / period
            plus = (plus * (period - 1) + plus_dm) / period
            minus = (minus * (period - 1) + minus_dm) / period
        if i < period:
            continue
        atr_out[i] = tr_avg
        total = plus + minus
        dx = 100 * abs(plus - minus) / total if total > 0 else 0.0
        if i < 2 * period:
            dx_avg += dx / period
            if i == 2 * period - 1:
                adx_out[i] = dx_avg
        else:
            dx_avg = (dx_avg * (period - 1) + dx) / period
            adx_out[i] = dx_avg
    return atr_out, adx_out


def bollinger(closes: Sequence[float], period: int = 20, width: float = 2.0) -> tuple[array, array, array]:
    size = len(closes)
    lower, middle, upper = _nans(size), _nans(size), _nans(size)
    for i in range(period - 1, size):
        window = closes[i - period + 1 : i + 1]
        mean = sum(window) / period
        deviation = sqrt(sum((value - mean) ** 2 for value in window) / period)
        lower[i], middle[i], upper[i] = mean - width * deviation, mean, mean + width * deviation
    return lower, middle, upper


def rolling_extreme(values: Sequence[float], period: int, highest: bool) -> array:
    out = _nans(len(values))
    queue: deque[int] = deque()
    for i, value in enumerate(values):
        while queue and (values[queue[-1]] <= value if highest else values[queue[-1]] >= value):
            queue.pop()
        queue.append(i)
        if queue[0] <= i - period:
            queue.popleft()
        if i >= period - 1:
            out[i] = values[queue[0]]
    return out


def cloud(candles: Candles) -> tuple[array, array]:
    """Nuvem de Ichimoku (9, 26, 52) projetada 26 velas: usa só dados de 26 velas atrás."""
    size = len(candles)
    top, bottom = _nans(size), _nans(size)

    def middle(period: int) -> list[float]:
        highs = rolling_extreme(candles.high, period, True)
        lows = rolling_extreme(candles.low, period, False)
        return [(a + b) / 2 for a, b in zip(highs, lows)]

    conversion, base, span_b = middle(9), middle(26), middle(52)
    for i in range(26, size):
        a, b = (conversion[i - 26] + base[i - 26]) / 2, span_b[i - 26]
        if not isnan(a) and not isnan(b):
            top[i], bottom[i] = max(a, b), min(a, b)
    return top, bottom


def daily_vwap(candles: Candles) -> array:
    """VWAP reiniciada a cada dia UTC."""
    out = _nans(len(candles))
    day = -1
    amount = volume = 0.0
    for i in range(len(candles)):
        current_day = candles.time[i] // 86400
        if current_day != day:
            day, amount, volume = current_day, 0.0, 0.0
        price = (candles.high[i] + candles.low[i] + candles.close[i]) / 3
        amount += price * candles.volume[i]
        volume += candles.volume[i]
        if volume > 0:
            out[i] = amount / volume
    return out


@dataclass(slots=True)
class Market:
    """Velas e todas as séries que o laboratório mede."""

    candles: Candles
    ema9: array = field(init=False)
    ema21: array = field(init=False)
    ema200: array = field(init=False)
    rsi: array = field(init=False)
    atr: array = field(init=False)
    atr_mean: array = field(init=False)
    adx: array = field(init=False)
    macd_hist: array = field(init=False)
    bb_lower: array = field(init=False)
    bb_middle: array = field(init=False)
    bb_upper: array = field(init=False)
    cloud_top: array = field(init=False)
    cloud_bottom: array = field(init=False)
    vwap: array = field(init=False)
    volume_mean: array = field(init=False)

    def __post_init__(self) -> None:
        c = self.candles
        self.ema9, self.ema21, self.ema200 = ema(c.close, 9), ema(c.close, 21), ema(c.close, 200)
        self.rsi = rsi(c.close)
        self.atr, self.adx = atr_adx(c)
        self.atr_mean = sma(self.atr, 100)
        line = array("d", (a - b for a, b in zip(ema(c.close, 12), ema(c.close, 26))))
        self.macd_hist = array("d", (a - b for a, b in zip(line, ema(line, 9))))
        self.bb_lower, self.bb_middle, self.bb_upper = bollinger(c.close)
        self.cloud_top, self.cloud_bottom = cloud(c)
        self.vwap = daily_vwap(c)
        self.volume_mean = sma(c.volume, 20)
