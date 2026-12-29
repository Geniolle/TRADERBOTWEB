"""Mede o resultado das operações e o efeito de cada indicador."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from math import erfc, sqrt

from app.lab.engine import CLOSED

MIN_TRADES = 30
TRAIN_SHARE = 0.7
LUCK_LIMIT = 0.05

Features = dict
Rule = Callable[[Features], bool]


@dataclass(frozen=True, slots=True)
class IndicatorFilter:
    key: str
    group: str
    label: str
    test: Rule


def _above(name: str, limit: float) -> Rule:
    return lambda f: f.get(name) is not None and f[name] > limit


def _below(name: str, limit: float) -> Rule:
    return lambda f: f.get(name) is not None and f[name] < limit


def _between(name: str, low: float, high: float) -> Rule:
    return lambda f: f.get(name) is not None and low <= f[name] < high


FILTERS: dict[str, IndicatorFilter] = {
    item.key: item
    for item in (
        IndicatorFilter("ema200_side", "Tendência", "Preço do lado certo da EMA 200", _above("ema200_favor", 0)),
        IndicatorFilter("ema200_slope", "Tendência", "EMA 200 inclinada a favor", _above("ema200_slope", 0)),
        IndicatorFilter("ema_gap", "Tendência", "EMA 9 e 21 bem separadas (mais de 0,5 ATR)", _above("ema_gap", 0.5)),
        IndicatorFilter("cloud", "Tendência", "Preço além da nuvem de Ichimoku", _above("cloud_favor", 0)),
        IndicatorFilter("adx_20", "Tendência", "ADX acima de 20 (há tendência)", _above("adx", 20)),
        IndicatorFilter("adx_30", "Tendência", "ADX acima de 30 (tendência forte)", _above("adx", 30)),
        IndicatorFilter("adx_low", "Tendência", "ADX abaixo de 20 (mercado lateral)", _below("adx", 20)),
        IndicatorFilter("rsi_favor", "Força", "RSI a favor (compra acima de 50, venda abaixo)", _above("side_rsi", 50)),
        IndicatorFilter("rsi_against", "Força", "RSI esticado contra (compra abaixo de 40, venda acima de 60)", _below("side_rsi", 40)),
        IndicatorFilter("macd_favor", "Força", "MACD a favor", _above("macd_favor", 0)),
        IndicatorFilter("macd_growing", "Força", "MACD ganhando força a favor", _above("macd_growing", 0)),
        IndicatorFilter("volume_high", "Volume", "Volume acima de 1,2 vez a média", _above("volume_ratio", 1.2)),
        IndicatorFilter("volume_low", "Volume", "Volume abaixo de 0,8 vez a média", _below("volume_ratio", 0.8)),
        IndicatorFilter("vwap", "Volume", "Preço do lado certo da VWAP do dia", _above("vwap_favor", 0)),
        IndicatorFilter("delta_favor", "Volume", "Delta a favor na vela de gatilho (compra domina)", _above("delta_favor", 0.1)),
        IndicatorFilter("delta_against", "Volume", "Delta contra na vela de gatilho (venda domina)", _below("delta_favor", -0.1)),
        IndicatorFilter("volatility_high", "Volatilidade", "Volatilidade alta (ATR acima de 1,2 vez a média)", _above("volatility", 1.2)),
        IndicatorFilter("volatility_low", "Volatilidade", "Volatilidade baixa (ATR abaixo de 0,8 vez a média)", _below("volatility", 0.8)),
        IndicatorFilter("body", "Vela", "Vela de gatilho forte a favor (corpo acima de 60%)", _above("body", 0.6)),
        IndicatorFilter("session_asia", "Horário", "Sessão da Ásia (0h às 8h UTC)", _between("hour", 0, 8)),
        IndicatorFilter("session_europe", "Horário", "Sessão da Europa (8h às 13h UTC)", _between("hour", 8, 13)),
        IndicatorFilter("session_us", "Horário", "Sessão dos EUA (13h às 21h UTC)", _between("hour", 13, 21)),
        IndicatorFilter("weekday", "Horário", "Só dias úteis", _below("weekday", 5)),
        IndicatorFilter("panel_score", "Painel", "Score do painel em 85 ou mais (aproximado)", _above("panel_score", 84)),
    )
}

# Faixas da visão "quando funciona e quando falha".
BUCKETS: tuple[tuple[str, tuple[tuple[str, Rule], ...]], ...] = (
    ("Tendência maior (EMA 200)", (
        ("A favor", _above("ema200_favor", 0)),
        ("Contra", lambda f: f["ema200_favor"] is not None and f["ema200_favor"] <= 0),
    )),
    ("Força da tendência (ADX)", (
        ("Lateral, abaixo de 20", _below("adx", 20)),
        ("Média, 20 a 30", _between("adx", 20, 30)),
        ("Forte, 30 ou mais", _between("adx", 30, 101)),
    )),
    ("RSI na direção da operação", (
        ("Abaixo de 40", _below("side_rsi", 40)),
        ("40 a 50", _between("side_rsi", 40, 50)),
        ("50 a 60", _between("side_rsi", 50, 60)),
        ("60 ou mais", _between("side_rsi", 60, 101)),
    )),
    ("MACD", (
        ("A favor", _above("macd_favor", 0)),
        ("Contra", lambda f: f["macd_favor"] is not None and f["macd_favor"] <= 0),
    )),
    ("Volume da vela de gatilho", (
        ("Baixo", _below("volume_ratio", 0.8)),
        ("Normal", _between("volume_ratio", 0.8, 1.2)),
        ("Alto", _between("volume_ratio", 1.2, float("inf"))),
    )),
    ("Delta da vela de gatilho", (
        ("A favor, acima de 0,1", _above("delta_favor", 0.1)),
        ("Neutro, entre -0,1 e 0,1", _between("delta_favor", -0.1, 0.1)),
        ("Contra, abaixo de -0,1", _below("delta_favor", -0.1)),
    )),
    ("Volatilidade (ATR)", (
        ("Baixa", _below("volatility", 0.8)),
        ("Normal", _between("volatility", 0.8, 1.2)),
        ("Alta", _between("volatility", 1.2, float("inf"))),
    )),
    ("Horário (UTC)", (
        ("Ásia, 0h às 8h", _between("hour", 0, 8)),
        ("Europa, 8h às 13h", _between("hour", 8, 13)),
        ("EUA, 13h às 21h", _between("hour", 13, 21)),
        ("Noite, 21h às 24h", _between("hour", 21, 24)),
    )),
    ("Dia", (
        ("Dias úteis", _below("weekday", 5)),
        ("Fim de semana", _between("weekday", 5, 7)),
    )),
    ("Lado", (
        ("Compra", lambda f: f["side"] == 1),
        ("Venda", lambda f: f["side"] == -1),
    )),
)


def _mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def _round(value: float | None, digits: int = 3) -> float | None:
    return None if value is None else round(value, digits)


def closed_only(trades: list[dict]) -> list[dict]:
    return [trade for trade in trades if trade["status"] in CLOSED]


def one_at_a_time(setups: list[dict]) -> list[dict]:
    """Uma operação por vez, na ordem do tempo."""
    trades: list[dict] = []
    free_from = 0
    for setup in setups:
        if setup["trigger_time"] < free_from:
            continue
        trades.append(setup)
        if setup["exit_time"] is None:
            break  # ainda armada ou aberta no fim dos dados
        free_from = setup["exit_time"]
    return trades


def summarize(trades: list[dict]) -> dict:
    """Taxa de acerto = alvo atingido / operações executadas e encerradas."""
    closed = closed_only(trades)
    net = [trade["net_r"] for trade in closed]
    wins = [value for value in net if value > 0]
    losses = [-value for value in net if value <= 0]
    streak = worst_streak = 0
    total = peak = drawdown = 0.0
    for value in net:
        streak = streak + 1 if value <= 0 else 0
        worst_streak = max(worst_streak, streak)
        total += value
        peak = max(peak, total)
        drawdown = max(drawdown, peak - total)
    average_win, average_loss = _mean(wins), _mean(losses)
    return {
        "setups": len(trades),
        "closed": len(closed),
        "not_filled": sum(trade["status"] == "not_filled" for trade in trades),
        "gains": sum(trade["status"] == "gain" for trade in closed),
        "losses": sum(trade["status"] == "loss" for trade in closed),
        "timeouts": sum(trade["status"] == "timeout" for trade in closed),
        "ambiguous": sum(trade["ambiguous"] for trade in closed),
        "hit_rate": _round(100 * sum(t["status"] == "gain" for t in closed) / len(closed), 1) if closed else None,
        "positive_rate": _round(100 * len(wins) / len(closed), 1) if closed else None,
        # Fração de operações positivas que zera a conta, com o ganho e a perda médios reais.
        "breakeven_rate": _round(100 * average_loss / (average_win + average_loss), 1)
        if average_win is not None and average_loss is not None and average_win + average_loss > 0 else None,
        "average_gross_r": _round(_mean([trade["gross_r"] for trade in closed])),
        "average_fee_r": _round(_mean([trade["fee_r"] for trade in closed])),
        "average_net_r": _round(_mean(net)),
        "total_net_r": round(total, 1),
        "maybe_luck": result_is_luck(net),
        "max_drawdown_r": round(drawdown, 1),
        "worst_losing_streak": worst_streak,
    }


def _variance_of_mean(values: list[float]) -> float:
    mean = sum(values) / len(values)
    return sum((value - mean) ** 2 for value in values) / (len(values) - 1) / len(values)


def result_is_luck(values: list[float]) -> bool:
    """A média pode ser zero de verdade? Teste bicaudal contra zero."""
    if len(values) < 2:
        return True
    spread = sqrt(_variance_of_mean(values))
    return spread > 0 and erfc(abs(sum(values) / len(values)) / spread / sqrt(2)) > LUCK_LIMIT


def luck_probability(with_filter: list[float], without: list[float]) -> float | None:
    """Chance de ver uma diferença destas se o indicador não fizesse nada (Welch, bicaudal)."""
    if len(with_filter) < 2 or len(without) < 2:
        return None

    spread = sqrt(_variance_of_mean(with_filter) + _variance_of_mean(without))
    difference = sum(with_filter) / len(with_filter) - sum(without) / len(without)
    if spread == 0:
        return 0.0 if difference else 1.0
    return erfc(abs(difference) / spread / sqrt(2))


def split(trades: list[dict], split_time: int) -> tuple[list[dict], list[dict]]:
    return (
        [trade for trade in trades if trade["trigger_time"] < split_time],
        [trade for trade in trades if trade["trigger_time"] >= split_time],
    )


def rate_filters(trades: list[dict], split_time: int, selected: list[str]) -> list[dict]:
    """Efeito de somar cada filtro às operações que já passaram nos filtros escolhidos.

    A taxa em R depende só da distância do stop. Um filtro que escolhe stops largos melhora
    o líquido sem acertar mais. Por isso "approved" exige melhora no bruto e no líquido, nos
    dois períodos. Se só o líquido melhora, o veredito é "cost_only".
    """
    closed = closed_only(trades)
    base = split(closed, split_time)

    def change(kept: list[dict], all_trades: list[dict], field: str) -> float | None:
        kept_mean = _mean([trade[field] for trade in kept])
        all_mean = _mean([trade[field] for trade in all_trades])
        return None if kept_mean is None or all_mean is None else kept_mean - all_mean

    rows = []
    for item in FILTERS.values():
        kept = [trade for trade in closed if item.test(trade["features"])]
        dropped = [trade for trade in closed if not item.test(trade["features"])]
        parts = split(kept, split_time)
        net = [change(part, whole, "net_r") for part, whole in zip(parts, base)]
        gross = [change(part, whole, "gross_r") for part, whole in zip(parts, base)]
        net_level = [_mean([trade["net_r"] for trade in part]) for part in parts]
        gross_level = [_mean([trade["gross_r"] for trade in part]) for part in parts]
        luck = luck_probability([t["gross_r"] for t in kept], [t["gross_r"] for t in dropped])
        better_net = all(value is not None and value > 0 for value in net)
        better_gross = all(value is not None and value > 0 for value in gross)
        if item.key in selected:
            verdict = "selected"
        elif min(len(part) for part in parts) < MIN_TRADES:
            verdict = "few_data"
        elif better_net:
            verdict = "approved" if better_gross else "cost_only"
        else:
            verdict = "rejected"
        rows.append({
            "key": item.key,
            "group": item.group,
            "label": item.label,
            "verdict": verdict,
            "train_count": len(parts[0]),
            "test_count": len(parts[1]),
            "train_gross_r": _round(gross_level[0]),
            "test_gross_r": _round(gross_level[1]),
            "train_gross_change": _round(gross[0]),
            "test_gross_change": _round(gross[1]),
            "train_net_r": _round(net_level[0]),
            "test_net_r": _round(net_level[1]),
            "train_net_change": _round(net[0]),
            "test_net_change": _round(net[1]),
            "hit_rate": _round(100 * sum(t["status"] == "gain" for t in kept) / len(kept), 1) if kept else None,
            "profitable": all(value is not None and value > 0 for value in net_level),
            "maybe_luck": luck is None or luck > LUCK_LIMIT,
        })
    return rows


def breakdown(trades: list[dict]) -> list[dict]:
    closed = closed_only(trades)
    groups = []
    for title, buckets in BUCKETS:
        rows = []
        for label, test in buckets:
            part = [trade for trade in closed if test(trade["features"])]
            rows.append({
                "label": label,
                "count": len(part),
                "gains": sum(trade["status"] == "gain" for trade in part),
                "losses": sum(trade["status"] == "loss" for trade in part),
                "timeouts": sum(trade["status"] == "timeout" for trade in part),
                "hit_rate": _round(100 * sum(t["status"] == "gain" for t in part) / len(part), 1) if part else None,
                "average_gross_r": _round(_mean([trade["gross_r"] for trade in part])),
                "average_net_r": _round(_mean([trade["net_r"] for trade in part])),
                "few_data": len(part) < MIN_TRADES,
            })
        groups.append({"title": title, "rows": rows})
    return groups


def equity_curve(trades: list[dict], max_points: int = 400) -> list[dict]:
    total, points = 0.0, []
    for trade in closed_only(trades):
        total += trade["net_r"]
        points.append({"time": trade["exit_time"], "total_r": round(total, 2)})
    if len(points) <= max_points:
        return points
    step = len(points) / max_points
    return [points[int(i * step)] for i in range(max_points)] + [points[-1]]


CONTEXT_CHECKS = ("ema200_side", "ema200_slope", "cloud", "adx_20", "rsi_favor", "macd_favor", "vwap")


def explain(trade: dict) -> dict:
    """Descreve o caminho da operação e o que estava contra na entrada. Não prova a causa."""
    status, best = trade["status"], trade["mfe_r"]
    reached = f"{best:.1f}".replace(".", ",")
    if status == "gain":
        path = "Chegou ao alvo."
    elif status == "timeout":
        path = "O tempo acabou antes do alvo e do stop."
    elif status == "not_filled":
        path = "O preço não tocou a entrada enquanto o setup valia. A ordem foi cancelada."
    elif status == "armed":
        path = "Setup armado. Esperando o preço tocar a entrada."
    elif status == "open":
        path = "Operação aberta."
    elif best < 0.3:
        path = "Foi quase direto ao stop."
    else:
        path = f"Andou {reached}R a favor e depois voltou ao stop."
    checks = [(FILTERS[key].label, FILTERS[key].test(trade["features"])) for key in CONTEXT_CHECKS]
    return {
        "path": path,
        "against": [label for label, ok in checks if not ok],
        "in_favor": [label for label, ok in checks if ok],
    }
