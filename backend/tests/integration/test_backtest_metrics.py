"""GET /backtests/{run}/instruments/{id}/metrics: statistics of a stored result, and that inputs change results."""

from decimal import Decimal

import pytest

from app.backtest_runs.metrics import MIN_DAILY_RETURNS, daily_series, return_statistics
from tests.integration.backtest_support import body
from tests.integration.test_backtest_api import API, alice, finished, inst  # noqa: F401

D = Decimal


def metrics(c, h, run, iid):
    r = c.get(f"{API}/{run['id']}/instruments/{iid}/metrics", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_metrics_agree_with_the_stored_trades_and_equity(market_client, alice, inst):  # noqa: F811
    _, h = alice
    run = finished(market_client, h, body([inst.id]))
    m = metrics(market_client, h, run, inst.id)
    trades = market_client.get(f"{API}/{run['id']}/instruments/{inst.id}/trades", headers=h).json()["items"]
    nets = [D(t["net_pnl"]) for t in trades]
    assert trades and m["trades"]["total_trades"] == len(trades) and D(m["trades"]["net_pnl"]) == sum(nets)
    assert D(m["final_equity"]) == D(run["capital"]) + sum(nets) == D(m["daily"][-1]["equity"])
    assert sum(D(x["net_pnl"]) for x in m["trades"]["monthly_net_pnl"]) == sum(nets)
    won, lost = sum(n for n in nets if n > 0), -sum(n for n in nets if n < 0)
    assert m["trades"]["profit_factor"] == (None if not lost else str((won / lost).quantize(D("0.0001"))))
    assert len(m["daily"]) < MIN_DAILY_RETURNS and m["statistics"]["strategy"] is None and "sessions" in m["statistics"]["unavailable_reason"]


@pytest.mark.parametrize("over", [
    {"capital": "50000.00"},
    {"start": "2026-11-06"},
    {"cost_model": {"fee_bps_per_side": "10", "slippage_bps": "5"}},
    {"mode": "PINNED", "candidates": [{"config_id": "e", "strategy_id": "EMA_CROSSOVER"}]},
])
def test_changing_an_input_changes_the_result(market_client, alice, inst, over):  # noqa: F811
    _, h = alice
    base = metrics(market_client, h, finished(market_client, h, body([inst.id])), inst.id)
    changed = metrics(market_client, h, finished(market_client, h, body([inst.id], **over)), inst.id)
    assert (changed["final_equity"], changed["daily"]) != (base["final_equity"], base["daily"])


def test_stop_parameters_change_the_trades(market_client, alice, inst):  # noqa: F811
    _, h = alice
    def run(**params):
        c = [{"config_id": "e", "strategy_id": "EMA_CROSSOVER", "params": params}]
        r = finished(market_client, h, body([inst.id], mode="PINNED", candidates=c))
        return market_client.get(f"{API}/{r['id']}/instruments/{inst.id}/trades", headers=h).json()["items"]
    wide, tight = run(stop_atr_multiple=6.0), run(stop_atr_multiple=0.5)
    assert wide and [t["stop_level"] for t in wide] != [t["stop_level"] for t in tight]


def test_metrics_are_private(market_client, alice, inst, make_market_user):  # noqa: F811
    _, h = alice
    run = finished(market_client, h, body([inst.id]))
    url = f"{API}/{run['id']}/instruments/{inst.id}/metrics"
    assert market_client.get(url).status_code == 401
    assert market_client.get(url, headers=make_market_user()[1]).status_code == 404
    assert market_client.get(f"{API}/{run['id']}/instruments/99999/metrics", headers=h).status_code == 404


def test_return_statistics_need_enough_sessions_and_find_a_known_beta():
    b = [0.01 if i % 2 else -0.008 for i in range(MIN_DAILY_RETURNS)]
    assert return_statistics(b[1:], b[1:])["relative"] is None
    r = return_statistics([2 * x for x in b], b)
    assert r["relative"]["beta"] == 2 and r["relative"]["correlation"] == 1
    flat = return_statistics([0.0] * len(b), b)
    assert flat["strategy"]["sharpe_ratio"] is None and flat["relative"]["beta"] == 0


def test_daily_series_measures_from_the_starting_capital():
    rows, rs, _ = daily_series([(1, D(110), D(90)), (2, D(99), D(99))], D(100))
    assert rs == [pytest.approx(0.1), pytest.approx(-0.1)]
    assert rows[0]["benchmark_drawdown_pct"] == 10 and rows[1]["drawdown_pct"] == 10 and rows[1]["return_pct"] == -1
