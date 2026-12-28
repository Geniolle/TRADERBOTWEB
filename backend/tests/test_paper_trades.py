from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.lab import paper
from app.storage.database import Base
from app.storage.models import PaperTradeModel


def _trade(trigger, status="armed", net_r=None, side="sell"):
    return {
        "trigger_time": trigger,
        "side": side,
        "entry": 100.0,
        "stop": 101.0,
        "target": 97.5,
        "status": status,
        "gross_r": net_r,
        "net_r": net_r,
        "fill_time": None,
        "exit_time": None,
        "exit_price": None,
    }


def _setups_fake(monkeypatch, by_pair):
    def fake_setups(symbol, timeframe, strategy, params):
        return None, by_pair.get((symbol, timeframe), [])

    monkeypatch.setattr(paper.service, "_setups", fake_setups)
    monkeypatch.setattr(paper.service, "pick_trades", lambda setups, filters: setups)


def _factory(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'paper.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, autoflush=False)
    monkeypatch.setattr(paper, "SessionLocal", factory)
    return factory


def test_refresh_grava_gatilhos_novos_e_atualiza_os_antigos(tmp_path, monkeypatch):
    factory = _factory(tmp_path, monkeypatch)
    trigger = paper.STARTED_AT + 3600
    _setups_fake(monkeypatch, {("BTC/USDT", "1h"): [_trade(trigger, status="open")]})

    assert paper.refresh() == 1
    assert paper.refresh() == 1  # segunda passada não duplica

    _setups_fake(monkeypatch, {("BTC/USDT", "1h"): [_trade(trigger, status="gain", net_r=1.2)]})
    paper.refresh()

    with factory() as db:
        rows = db.execute(select(PaperTradeModel)).scalars().all()
    assert len(rows) == 1
    assert rows[0].status == "gain"
    assert rows[0].net_r == 1.2


def test_refresh_ignora_gatilhos_antes_do_inicio(tmp_path, monkeypatch):
    _factory(tmp_path, monkeypatch)
    _setups_fake(monkeypatch, {("BTC/USDT", "4h"): [_trade(paper.STARTED_AT - 1)]})

    assert paper.refresh() == 0


def test_list_trades_acumula_so_as_fechadas(tmp_path, monkeypatch):
    _factory(tmp_path, monkeypatch)
    t1 = paper.STARTED_AT + 3600
    t2 = paper.STARTED_AT + 7200
    t3 = paper.STARTED_AT + 10800
    _setups_fake(
        monkeypatch,
        {
            ("BTC/USDT", "1h"): [
                _trade(t1, status="gain", net_r=1.0),
                _trade(t2, status="open", net_r=None),
            ],
            ("ETH/USDT", "1h"): [_trade(t3, status="loss", net_r=-0.5)],
        },
    )
    paper.refresh()

    data = paper.list_trades()
    assert [t["trigger_time"] for t in data["trades"]] == [t3, t2, t1]
    assert [c["r"] for c in data["cumulative"]] == [1.0, 0.5]
    assert data["started_at"] == paper.STARTED_AT
