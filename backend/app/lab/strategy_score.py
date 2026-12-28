"""Score das estratégias do painel, igual ao navegador.

Espelha web/src/components/chart/ChartSummary.tsx (tendência geral, médias, RSI,
MACD, nuvem, ADX, volume) e web/src/services/buildStrategies.ts (Pullback e
Cruzamento de Médias). Entrada: velas fechadas em ordem cronológica, com
open_time em ISO (UTC), open, high, low, close e volume como texto.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

CROSSOVER_ID = "strategy-moving-average-crossover"
PULLBACK_ID = "strategy-pullback"
TRIGGER_MIN_SCORE = 70


def _num(value: Any) -> float | None:
    # Mesmo que parseNumber: texto vazio vira None.
    if not value:
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def _day_key(value: Any) -> str | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).strftime("%Y-%m-%d")


def _values(candles: list[dict[str, Any]], field: str) -> list[float]:
    return [v for v in (_num(c.get(field)) for c in candles) if v is not None]


def _sma(values: list[float], period: int) -> float | None:
    if len(values) < period:
        return None
    return sum(values[-period:]) / period


def _ema_series(values: list[float], period: int) -> list[float | None]:
    # Igual a calculateExponentialAverage: semente = média dos primeiros `period`.
    out: list[float | None] = [None] * len(values)
    if len(values) < period:
        return out
    multiplier = 2 / (period + 1)
    average = sum(values[:period]) / period
    out[period - 1] = average
    for index in range(period, len(values)):
        average = (values[index] - average) * multiplier + average
        out[index] = average
    return out


def _rsi(values: list[float], period: int = 14) -> float | None:
    if len(values) <= period:
        return None
    gains = 0.0
    losses = 0.0
    for index in range(1, period + 1):
        change = values[index] - values[index - 1]
        if change >= 0:
            gains += change
        else:
            losses += abs(change)
    average_gain = gains / period
    average_loss = losses / period
    for index in range(period + 1, len(values)):
        change = values[index] - values[index - 1]
        gain = change if change > 0 else 0.0
        loss = abs(change) if change < 0 else 0.0
        average_gain = (average_gain * (period - 1) + gain) / period
        average_loss = (average_loss * (period - 1) + loss) / period
    if average_loss == 0:
        return 100.0
    return 100 - 100 / (1 + average_gain / average_loss)


def _adx(highs: list[float], lows: list[float], closes: list[float], period: int = 14) -> float | None:
    if len(highs) <= period * 2 or len(lows) <= period * 2 or len(closes) <= period * 2:
        return None
    tr_list: list[float] = []
    plus_list: list[float] = []
    minus_list: list[float] = []
    for index in range(1, len(highs)):
        high_diff = highs[index] - highs[index - 1]
        low_diff = lows[index - 1] - lows[index]
        plus = high_diff if high_diff > low_diff and high_diff > 0 else 0.0
        minus = low_diff if low_diff > high_diff and low_diff > 0 else 0.0
        tr = max(
            highs[index] - lows[index],
            abs(highs[index] - closes[index - 1]),
            abs(lows[index] - closes[index - 1]),
        )
        tr_list.append(tr)
        plus_list.append(plus)
        minus_list.append(minus)
    if len(tr_list) < period:
        return None
    tr_s = sum(tr_list[:period])
    plus_s = sum(plus_list[:period])
    minus_s = sum(minus_list[:period])
    dx_values: list[float] = []
    for index in range(period, len(tr_list)):
        if index > period:
            tr_s = tr_s - tr_s / period + tr_list[index]
            plus_s = plus_s - plus_s / period + plus_list[index]
            minus_s = minus_s - minus_s / period + minus_list[index]
        plus_di = 0.0 if tr_s == 0 else (plus_s / tr_s) * 100
        minus_di = 0.0 if tr_s == 0 else (minus_s / tr_s) * 100
        di_sum = plus_di + minus_di
        dx_values.append(0.0 if di_sum == 0 else (abs(plus_di - minus_di) / di_sum) * 100)
    if len(dx_values) < period:
        return None
    adx = sum(dx_values[:period]) / period
    for index in range(period, len(dx_values)):
        adx = (adx * (period - 1) + dx_values[index]) / period
    return adx


def _macd(values: list[float]) -> tuple[float | None, float | None, float | None]:
    if len(values) < 35:
        return None, None, None
    ema12 = _ema_series(values, 12)
    ema26 = _ema_series(values, 26)
    macd_series = [
        ema12[i] - ema26[i]
        for i in range(len(values))
        if ema12[i] is not None and ema26[i] is not None
    ]
    if len(macd_series) < 9:
        return None, None, None
    macd = macd_series[-1]
    signal = _ema_series(macd_series, 9)[-1]
    histogram = macd - signal if signal is not None else None
    return macd, signal, histogram


def _cloud(highs: list[float], lows: list[float], closes: list[float]) -> tuple[float | None, float | None, float | None]:
    if len(highs) < 52 or len(lows) < 52 or not closes:
        return None, None, None
    conversion = (max(highs[-9:]) + min(lows[-9:])) / 2
    base = (max(highs[-26:]) + min(lows[-26:])) / 2
    span_a = (conversion + base) / 2
    span_b = (max(highs[-52:]) + min(lows[-52:])) / 2
    return max(span_a, span_b), min(span_a, span_b), closes[-1]


def _trend_label(candles: list[dict[str, Any]]) -> tuple[str, float | None]:
    if not candles:
        return "Lateral", None
    last = candles[-1]
    current_day = _day_key(last.get("open_time"))
    day_candles = (
        [c for c in candles if _day_key(c.get("open_time")) == current_day]
        if current_day
        else candles
    )
    first = day_candles[0] if day_candles else candles[0]
    open_price = _num(first.get("open"))
    current_price = _num(last.get("close"))
    if current_price is None:
        current_price = _num(first.get("close"))
    if open_price is None or current_price is None or open_price == 0:
        return "Lateral", current_price
    percent = (current_price - open_price) / open_price * 100
    if percent > 0.05:
        return "Alta", current_price
    if percent < -0.05:
        return "Baixa", current_price
    return "Lateral", current_price


def _ma_bias(
    price: float | None,
    ema9: float | None,
    ema21: float | None,
    dist9: float | None,
    dist21: float | None,
    global_state: str,
) -> str:
    if price is None or ema9 is None or ema21 is None:
        return "Lateral"
    close9 = dist9 is not None and abs(dist9) <= 0.03
    close21 = dist21 is not None and abs(dist21) <= 0.03
    if global_state == "Alta":
        return "Alta"
    if global_state == "Baixa":
        return "Baixa"
    if close9 and close21:
        return "Lateral"
    if price > ema9 and price > ema21:
        return "Alta"
    if price < ema9 and price < ema21:
        return "Baixa"
    return "Lateral"


def _rsi_bias(rsi: float | None) -> str:
    if rsi is None:
        return "Lateral"
    if rsi >= 55:
        return "Alta"
    if rsi >= 45:
        return "Lateral"
    return "Baixa"


def _macd_state(macd: float | None, signal: float | None, hist: float | None) -> tuple[str, str]:
    if macd is None or signal is None or hist is None:
        return "Sem leitura", "Lateral"
    gap = abs(hist)
    if hist > 0 and macd > signal:
        return ("Aceleração compradora" if gap > 0.0001 else "Recuperação compradora"), "Alta"
    if hist < 0 and macd < signal:
        return ("Aceleração vendedora" if gap > 0.0001 else "Pressão vendedora"), "Baixa"
    return "Equilíbrio", "Lateral"


def _cloud_state(price: float | None, top: float | None, bottom: float | None) -> tuple[str, str]:
    if price is None or top is None or bottom is None:
        return "Sem leitura", "Lateral"
    if price > top:
        return "Preço acima da nuvem", "Alta"
    if price < bottom:
        return "Preço abaixo da nuvem", "Baixa"
    return "Preço dentro da nuvem", "Lateral"


def _header_label(
    trend: str,
    ma_bias: str,
    rsi_bias: str,
    macd_bias: str,
    cloud_bias: str,
    adx: float | None,
    volume_now: float | None,
    volume_avg20: float | None,
) -> str:
    bull = 0
    bear = 0
    cons = 0

    def add(bias: str, points: int) -> None:
        nonlocal bull, bear, cons
        if bias == "Alta":
            bull += points
        elif bias == "Baixa":
            bear += points
        else:
            cons += points

    add(trend, 18)
    add(ma_bias, 18)
    add(rsi_bias, 14)
    add(macd_bias, 14)
    add(cloud_bias, 16)
    if adx is not None:
        if adx < 20:
            cons += 10
        elif adx < 25:
            cons += 6
        elif bull > bear:
            bull += 10
        elif bear > bull:
            bear += 10
        else:
            cons += 10
    if volume_now is not None and volume_avg20 is not None and volume_avg20 > 0:
        if volume_now > volume_avg20:
            if bull > bear:
                bull += 4
            elif bear > bull:
                bear += 4
            else:
                cons += 4
        else:
            cons += 4
    max_score = max(bull, bear, cons)
    gap = abs(bull - bear)
    if cons >= bull and cons >= bear:
        return "Consolidado"
    if gap <= 10 and cons >= max_score * 0.75:
        return "Consolidado"
    if bull > bear:
        return "Alta"
    if bear > bull:
        return "Baixa"
    return "Consolidado"


def _volume_state(volume_now: float | None, volume_avg20: float | None) -> str:
    if volume_now is None or volume_avg20 is None:
        return "Sem leitura"
    if volume_avg20 == 0:
        return "Volume inconclusivo"
    ratio = volume_now / volume_avg20
    if ratio >= 1.2:
        return "Volume acima da média"
    if ratio >= 0.9:
        return "Volume normal"
    return "Volume abaixo da média"


def _context(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Todos os valores que o painel usa para as estratégias, na última vela."""
    closes = _values(candles, "close")
    highs = _values(candles, "high")
    lows = _values(candles, "low")
    volumes = _values(candles, "volume")

    trend, price = _trend_label(candles)
    ema9 = _ema_series(closes, 9)[-1] if closes else None
    ema21 = _ema_series(closes, 21)[-1] if closes else None
    sma200 = _sma(closes, 200)

    dist9 = (price - ema9) / ema9 * 100 if price is not None and ema9 not in (None, 0) else None
    dist21 = (price - ema21) / ema21 * 100 if price is not None and ema21 not in (None, 0) else None
    global_state = "Neutro"
    if price is not None and ema9 is not None and ema21 is not None and sma200 is not None:
        if price > ema9 > ema21 and price > sma200:
            global_state = "Alta"
        elif price < ema9 < ema21 and price < sma200:
            global_state = "Baixa"
    ma_bias = _ma_bias(price, ema9, ema21, dist9, dist21, global_state)

    macd, signal, hist = _macd(closes)
    rsi = _rsi(closes, 14)
    adx = _adx(highs, lows, closes, 14)
    top, bottom, cloud_price = _cloud(highs, lows, closes)
    cloud_state, cloud_bias = _cloud_state(cloud_price, top, bottom)
    macd_state, macd_bias = _macd_state(macd, signal, hist)

    volume_now = volumes[-1] if volumes else None
    volume_avg20 = _sma(volumes, 20)
    volume_inconclusive = volume_now is not None and volume_avg20 == 0

    header = _header_label(
        trend, ma_bias, _rsi_bias(rsi), macd_bias, cloud_bias, adx, volume_now, volume_avg20
    )
    return {
        "candles": candles,
        "trend": header,
        "price": price,
        "ema9": ema9,
        "ema21": ema21,
        "sma200": sma200,
        "hist": hist,
        "rsi": rsi,
        "adx": adx,
        "cloud": cloud_state.lower(),
        "macd": macd_state.lower(),
        "volume_inconclusive": volume_inconclusive,
        "volume_state": _volume_state(volume_now, volume_avg20),
        "cloud_top": top,
        "cloud_bottom": bottom,
    }


def crossover_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Direção e score do Cruzamento de Médias na última vela de `candles`."""
    c = _context(candles)
    ema9, ema21, sma200, price, hist = c["ema9"], c["ema21"], c["sma200"], c["price"], c["hist"]
    trend_l = c["trend"].lower()
    cloud_l = c["cloud"]
    macd_l = c["macd"]
    bull_cross = ema9 is not None and ema21 is not None and ema9 > ema21
    bear_cross = ema9 is not None and ema21 is not None and ema9 < ema21
    above200 = price is not None and sma200 is not None and price > sma200
    below200 = price is not None and sma200 is not None and price < sma200

    score = 0
    direction = "neutral"
    if bull_cross:
        direction = "buy"
        score += 26
        if above200:
            score += 18
        if "acima" in cloud_l or "saída" in cloud_l:
            score += 10
        if "compr" in macd_l:
            score += 16
        if hist is not None and hist > 0:
            score += 10
        if "alta" in trend_l:
            score += 10
    elif bear_cross:
        direction = "sell"
        score += 26
        if below200:
            score += 18
        if "abaixo" in cloud_l or "saída" in cloud_l:
            score += 10
        if "vend" in macd_l:
            score += 16
        if hist is not None and hist < 0:
            score += 10
        if "baixa" in trend_l:
            score += 10
    else:
        if ema9 is not None and ema21 is not None and ema21 != 0 and abs((ema9 - ema21) / ema21 * 100) <= 0.03:
            score += 14
        if hist is not None and abs(hist) <= 0.00003:
            score += 8

    return {"direction": direction, "score": _round(score), "trend": c["trend"]}


def _pullback_touch(c: dict[str, Any], side: str) -> tuple[bool, bool]:
    """Toque e rejeição na zona EMA 9/21 nas últimas 23 velas válidas de 24."""
    ema9, ema21 = c["ema9"], c["ema21"]
    if ema9 is None or ema21 is None:
        return False, False
    recent = []
    for candle in c["candles"][-24:]:
        values = [_num(candle.get(f)) for f in ("open", "high", "low", "close")]
        if any(v is None for v in values):
            continue
        recent.append(values)
    if not recent:
        return False, False
    zone_top = max(ema9, ema21)
    zone_bottom = min(ema9, ema21)
    touched = False
    rejected = False
    for open_, high, low, close in recent[-23:]:
        if not (high >= zone_bottom and low <= zone_top):
            continue
        touched = True
        if side == "buy":
            is_rejection = close >= zone_top or close > open_
        else:
            is_rejection = close <= zone_bottom or close < open_
        if is_rejection:
            rejected = True
    return touched, rejected


def pullback_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Direção e score do Pullback na última vela de `candles`."""
    c = _context(candles)
    price, ema9, ema21, rsi, adx = c["price"], c["ema9"], c["ema21"], c["rsi"], c["adx"]
    trend_l = c["trend"].lower()
    cloud_l = c["cloud"]
    macd_l = c["macd"]
    volume_bad = c["volume_inconclusive"]
    bullish = "alta" in trend_l
    bearish = "baixa" in trend_l
    neutral = not bullish and not bearish

    score = 0
    touched = False
    direction = "neutral"

    if bullish:
        direction = "buy"
        touched, rejected = _pullback_touch(c, "buy")
        if ema9 is not None and ema21 is not None and ema9 > ema21:
            score += 10
        if "acima" in cloud_l:
            score += 10
        if touched:
            score += 25
        if rejected:
            score += 20
        if rsi is not None and 50 <= rsi <= 62:
            score += 10
        elif rsi is not None and 46 <= rsi < 50:
            score += 5
        elif rsi is not None and rsi > 68:
            score -= 10
        if adx is not None and 18 <= adx <= 30:
            score += 5
        elif adx is not None and adx < 15:
            score -= 8
        elif adx is not None and adx > 35:
            score -= 5
        if "compr" in macd_l:
            score += 10
        if "vend" in macd_l:
            score -= 12
        if volume_bad:
            score -= 5
    elif bearish:
        direction = "sell"
        touched, rejected = _pullback_touch(c, "sell")
        if ema9 is not None and ema21 is not None and ema9 < ema21:
            score += 10
        if "abaixo" in cloud_l:
            score += 10
        if touched:
            score += 25
        if rejected:
            score += 20
        if rsi is not None and 38 <= rsi <= 50:
            score += 10
        elif rsi is not None and 50 < rsi <= 54:
            score += 5
        elif rsi is not None and rsi < 35:
            score -= 10
        if adx is not None and 18 <= adx <= 30:
            score += 5
        elif adx is not None and adx < 15:
            score -= 8
        elif adx is not None and adx > 35:
            score -= 5
        if "vend" in macd_l:
            score += 10
        if "compr" in macd_l:
            score -= 12
        if volume_bad:
            score -= 5
    elif neutral:
        dist9 = (price - ema9) / ema9 * 100 if price is not None and ema9 not in (None, 0) else None
        dist21 = (price - ema21) / ema21 * 100 if price is not None and ema21 not in (None, 0) else None
        if adx is not None and adx < 20:
            score += 12
        if dist9 is not None and abs(dist9) <= 0.08:
            score += 8
        if dist21 is not None and abs(dist21) <= 0.12:
            score += 8
        if rsi is not None and 45 <= rsi <= 55:
            score += 8

    if (bullish or bearish) and not touched:
        score = min(score, 54)

    return {"direction": direction, "score": _round(score), "trend": c["trend"]}


def _round(value: float) -> int:
    # Igual a roundScore: Math.round(clamp(v, 0, 100)).
    return int(math.floor(min(max(value, 0), 100) + 0.5))


def is_trigger(result: dict[str, Any]) -> bool:
    return result["direction"] != "neutral" and result["score"] >= TRIGGER_MIN_SCORE


RANGE_ID = "strategy-range-breakout"


def range_breakout_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Score do Rompimento de Range. A direção é sempre venda, como no painel."""
    c = _context(candles)
    price, ema9, ema21, rsi, adx, hist = c["price"], c["ema9"], c["ema21"], c["rsi"], c["adx"], c["hist"]
    trend_l = c["trend"].lower()
    macd_l = c["macd"]
    bearish = "baixa" in trend_l
    neutral = "consolid" in trend_l or "lateral" in trend_l or "neutro" in trend_l
    below9 = price is not None and ema9 is not None and price < ema9
    below21 = price is not None and ema21 is not None and price < ema21

    score = 0
    if neutral or bearish:
        score += 18
    if adx is not None and 18 <= adx <= 24.99:
        score += 20
    elif adx is not None and 25 <= adx <= 32:
        score += 12
    elif adx is not None and adx < 15:
        score -= 8
    elif adx is not None and adx > 35:
        score -= 6
    if "vend" in macd_l:
        score += 12
    if hist is not None and hist < 0:
        score += 12
    if hist is not None and hist < -0.00005:
        score += 8
    if "compr" in macd_l:
        score -= 14
    if below9:
        score += 8
    if below21:
        score += 8
    if rsi is not None and 38 <= rsi <= 52:
        score += 8
    elif rsi is not None and rsi < 32:
        score -= 8
    if not bearish and not neutral:
        score -= 14

    return {"direction": "sell", "score": _round(score), "trend": c["trend"]}


FADE_ID = "strategy-fade"


def fade_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Score do Fade. A direção é sempre compra, como no painel."""
    c = _context(candles)
    price, ema9, rsi, adx, hist = c["price"], c["ema9"], c["rsi"], c["adx"], c["hist"]
    bearish = "baixa" in c["trend"].lower()
    macd_l = c["macd"]
    weak_adx = adx is not None and 18 <= adx <= 23
    below9 = price is not None and ema9 is not None and price < ema9
    dist9 = (price - ema9) / ema9 * 100 if price is not None and ema9 not in (None, 0) else None
    far = dist9 is not None and dist9 <= -0.08

    score = 0
    if bearish:
        score += 18
    if weak_adx:
        score += 18
    if rsi is not None and rsi <= 33:
        score += 24
    elif rsi is not None and rsi <= 36:
        score += 12
    elif rsi is not None and rsi > 40:
        score -= 10
    if below9:
        score += 8
    if far:
        score += 18
    elif dist9 is not None and dist9 > -0.03:
        score -= 8
    if adx is not None and adx >= 25:
        score -= 18
    if "vend" in macd_l:
        score -= 6
    if hist is not None and hist < -0.00008:
        score -= 10
    if c["volume_inconclusive"]:
        score -= 4
    if not bearish:
        score -= 12

    return {"direction": "buy", "score": _round(score), "trend": c["trend"]}


MEAN_REVERSION_ID = "strategy-mean-reversion"


def mean_reversion_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Score da Reversão à Média. Direção vem do esticão (venda acima, compra abaixo)."""
    c = _context(candles)
    price, ema21, sma200, rsi, adx = c["price"], c["ema21"], c["sma200"], c["rsi"], c["adx"]
    macd_l = c["macd"]
    trend_l = c["trend"].lower()
    d21 = (price - ema21) / ema21 * 100 if price is not None and ema21 not in (None, 0) else None
    d200 = (price - sma200) / sma200 * 100 if price is not None and sma200 not in (None, 0) else None
    far_above = (d21 is not None and d21 >= 0.5) or (d200 is not None and d200 >= 0.5)
    far_below = (d21 is not None and d21 <= -0.5) or (d200 is not None and d200 <= -0.5)
    overbought = rsi is not None and rsi >= 70
    oversold = rsi is not None and rsi <= 30

    score = 0
    direction = "neutral"
    if far_above and overbought:
        direction = "sell"
        score += 30
        if d21 is not None and d21 >= 0.5:
            score += 20
        if d200 is not None and d200 >= 0.5:
            score += 18
        score += 18 if rsi >= 75 else 12
        if adx is not None and adx < 30:
            score += 8
        if "compr" in macd_l:
            score += 4
    elif far_below and oversold:
        direction = "buy"
        score += 30
        if d21 is not None and d21 <= -0.5:
            score += 20
        if d200 is not None and d200 <= -0.5:
            score += 18
        score += 18 if rsi <= 25 else 12
        if adx is not None and adx < 30:
            score += 8
        if "vend" in macd_l:
            score += 4
    else:
        if "baixa" in trend_l or "alta" in trend_l:
            score += 8
        if rsi is not None and (rsi >= 60 or rsi <= 40):
            score += 8
        if (d21 is not None and abs(d21) >= 0.25) or (d200 is not None and abs(d200) >= 0.25):
            score += 8

    return {"direction": direction, "score": _round(score), "trend": c["trend"]}


VOLATILITY_ID = "strategy-volatility-breakout"


def volatility_breakout_score(candles: list[dict[str, Any]]) -> dict[str, Any]:
    """Score do Rompimento de Volatilidade. Direção é sempre neutra, como no painel."""
    c = _context(candles)
    price, ema9, ema21, adx = c["price"], c["ema9"], c["ema21"], c["adx"]
    top, bottom = c["cloud_top"], c["cloud_bottom"]
    volume_l = c["volume_state"].lower()
    cloud_l = c["cloud"]
    trend_l = c["trend"].lower()

    inside = price is not None and top is not None and bottom is not None and bottom <= price <= top
    sleeping = adx is not None and adx < 20
    compressed = (
        price is not None
        and ema9 is not None
        and ema21 is not None
        and abs((ema9 - ema21) / ema21 * 100) <= 0.05
    )

    score = 0
    if inside:
        score += 24
    if sleeping:
        score += 24
    if compressed:
        score += 18
    if "inconclusivo" in volume_l:
        score -= 4
    elif "normal" in volume_l or "acima" in volume_l:
        score += 8
    if "dentro" in cloud_l:
        score += 10
    if "consolid" in trend_l or "neutro" in trend_l:
        score += 10

    return {"direction": "neutral", "score": _round(score), "trend": c["trend"]}


def atr14(candles: list[dict[str, Any]], period: int = 14) -> float | None:
    """ATR simples: média do True Range das últimas `period` velas."""
    highs = _values(candles, "high")
    lows = _values(candles, "low")
    closes = _values(candles, "close")
    if len(closes) < period + 1 or len(highs) != len(closes) or len(lows) != len(closes):
        return None
    trs = [
        max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1]))
        for i in range(len(closes) - period, len(closes))
    ]
    return sum(trs) / period


SCORERS = {
    "crossover": crossover_score,
    "pullback": pullback_score,
    "range_breakout": range_breakout_score,
    "fade": fade_score,
    "mean_reversion": mean_reversion_score,
}
