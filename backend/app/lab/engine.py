"""Simula os setups vela a vela.

Regras que evitam resultado otimista:
- a vela de gatilho nunca decide o resultado, só as seguintes;
- alvo e stop na mesma vela contam como stop;
- numa ordem limite, o alvo tocado na própria vela de execução não conta, porque
  não dá para saber se veio antes da execução (exceto se executou na abertura);
- se o preço abre além do stop, sai na abertura, não no stop.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import isnan
from typing import Literal

from app.lab.indicators import Market
from app.lab.setups import Params, Setup, STRATEGIES

Status = Literal["armed", "open", "gain", "loss", "timeout", "not_filled"]
CLOSED: tuple[Status, ...] = ("gain", "loss", "timeout")


@dataclass(slots=True)
class Trade:
    setup: Setup
    status: Status = "armed"
    fill_index: int | None = None
    fill_price: float | None = None
    exit_index: int | None = None
    exit_price: float | None = None
    gross_r: float | None = None
    fee_r: float | None = None
    net_r: float | None = None
    mfe_r: float = 0.0
    mae_r: float = 0.0
    ambiguous: bool = False  # alvo e stop na mesma vela: não dá para saber qual veio antes


def _fill(setup: Setup, open_: float, high: float, low: float) -> tuple[float, bool] | None:
    """Preço de execução e se executou logo na abertura."""
    side, entry = setup.side, setup.entry
    if setup.mode == "market":
        return open_, True
    if setup.mode == "limit":
        if side * (open_ - entry) <= 0:
            return open_, True
        return (entry, False) if (low <= entry if side == 1 else high >= entry) else None
    if side * (open_ - entry) >= 0:
        return open_, True
    return (entry, False) if (high >= entry if side == 1 else low <= entry) else None


def simulate(m: Market, setup: Setup, p: Params) -> Trade:
    c, side, trade = m.candles, setup.side, Trade(setup)
    risk = side * (setup.entry - setup.stop)
    entry_bars = 1 if setup.mode == "market" else p.entry_bars

    def close(index: int, price: float, status: Status) -> Trade:
        assert trade.fill_price is not None
        trade.exit_index, trade.exit_price, trade.status = index, price, status
        trade.gross_r = side * (price - trade.fill_price) / risk
        trade.fee_r = (trade.fill_price + price) * p.fee_percent / 100 / risk
        trade.net_r = trade.gross_r - trade.fee_r
        return trade

    for i in range(setup.index + 1, len(c)):
        open_, high, low = c.open[i], c.high[i], c.low[i]
        favorable, adverse = (high, low) if side == 1 else (low, high)
        stop_hit = side * (adverse - setup.stop) <= 0
        target_hit = side * (favorable - setup.target) >= 0
        from_open = True

        if trade.fill_index is None:
            fill = _fill(setup, open_, high, low)
            if fill is not None and side * (fill[0] - setup.stop) <= 0:
                fill = None  # abriu já além do stop: o setup morreu antes da ordem
                stop_hit = True
            elif fill is not None and side * (fill[0] - setup.target) >= 0:
                fill = None  # abriu já além do alvo: não sobrou movimento
            if fill is None:
                if stop_hit or target_hit or i - setup.index >= entry_bars:
                    trade.status, trade.exit_index = "not_filled", i
                    return trade
                continue
            trade.fill_price, from_open = fill
            trade.fill_index, trade.status = i, "open"
            if setup.mode == "limit" and not from_open:
                target_hit = False
                favorable = c.close[i]

        assert trade.fill_price is not None and trade.fill_index is not None
        trade.mae_r = max(trade.mae_r, side * (trade.fill_price - adverse) / risk)
        if stop_hit:
            trade.ambiguous = target_hit
            gapped = i > trade.fill_index and side * (open_ - setup.stop) < 0
            return close(i, open_ if gapped else setup.stop, "loss")
        trade.mfe_r = max(trade.mfe_r, side * (favorable - trade.fill_price) / risk)
        if target_hit:
            return close(i, setup.target, "gain")
        if i - trade.fill_index + 1 >= p.timeout_bars:
            return close(i, c.close[i], "timeout")

    return trade


def simulate_all(m: Market, strategy_key: str, p: Params) -> list[Trade]:
    """Simula cada setup sozinho. Quais viram operação depende dos filtros: ver service.pick_trades."""
    return [simulate(m, setup, p) for setup in STRATEGIES[strategy_key].find(m, p)]


def _number(value: float, digits: int = 2) -> float | None:
    return None if isnan(value) else round(value, digits)


def snapshot(m: Market, i: int, side: int) -> dict[str, float | int | None]:
    """Mercado no fechamento da vela i. Valores com 'favor' são positivos quando ajudam o lado."""
    c, atr = m.candles, m.atr[i]
    band = m.bb_upper[i] - m.bb_lower[i]
    size = c.high[i] - c.low[i]
    past = m.ema200[i - 10] if i >= 10 else float("nan")
    cloud_edge = m.cloud_top[i] if side == 1 else m.cloud_bottom[i]
    nan = float("nan")
    volume = c.volume[i]
    taker = c.taker_buy[i] if c.taker_buy is not None else nan
    # Delta de -1 (só venda) a +1 (só compra), visto a favor do lado da operação.
    delta = side * (2 * taker - volume) / volume if volume and taker == taker else nan
    return {
        "rsi": _number(m.rsi[i], 1),
        "adx": _number(m.adx[i], 1),
        "macd_favor": _number(side * m.macd_hist[i], 4),
        "macd_growing": _number(side * (m.macd_hist[i] - m.macd_hist[i - 1]), 4),
        "volume_ratio": _number(c.volume[i] / m.volume_mean[i] if m.volume_mean[i] else nan),
        "delta_favor": _number(delta, 3),
        "ema200_favor": _number(side * (c.close[i] - m.ema200[i]) / atr if atr else nan),
        "ema200_slope": _number(side * (m.ema200[i] - past) / atr if atr else nan, 3),
        "ema_gap": _number(side * (m.ema9[i] - m.ema21[i]) / atr if atr else nan),
        "vwap_favor": _number(side * (c.close[i] - m.vwap[i]) / atr if atr else nan),
        "cloud_favor": _number(side * (c.close[i] - cloud_edge) / atr if atr else nan),
        "volatility": _number(atr / m.atr_mean[i] if m.atr_mean[i] else nan),
        "band_position": _number((c.close[i] - m.bb_lower[i]) / band if band else nan),
        "body": _number(side * (c.close[i] - c.open[i]) / size if size else 0.0),
        "hour": c.time[i] // 3600 % 24,
        "weekday": (c.time[i] // 86400 + 3) % 7,  # 0 = segunda
    }


def panel_score(features: dict) -> int:
    """Aproxima o score do card Pullback do painel. A nuvem aqui é a projetada, e os
    rótulos de texto do painel (tendência geral e volume) ficam de fora."""
    side_rsi, adx = features["side_rsi"], features["adx"]
    score = 55  # EMA alinhada, toque e rejeição: sempre verdade no gatilho
    if (features["cloud_favor"] or 0) > 0:
        score += 10
    if side_rsi is not None:
        score += 10 if 50 <= side_rsi <= 62 else 5 if 46 <= side_rsi < 50 else -10 if side_rsi > 68 else 0
    if adx is not None:
        score += 5 if 18 <= adx <= 30 else -8 if adx < 15 else -5 if adx > 35 else 0
    score += 10 if (features["macd_favor"] or 0) > 0 else -12
    return score


def features_at(m: Market, i: int, side: int) -> dict:
    values: dict = snapshot(m, i, side)
    # RSI espelhado: numa venda, 40 vira 60. Assim a mesma faixa serve aos dois lados.
    values["side_rsi"] = values["rsi"] if side == 1 or values["rsi"] is None else round(100 - values["rsi"], 1)
    return values
