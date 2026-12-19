"""The reporting endpoints behind the frontend: summary, trade history, equity curve, risk overview, order preview,
quotes and settings. Prices are synthetic fixture bars; expected amounts are derived from the stored fills."""

from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.db.models import AuditEvent, Fill, Order, RiskDecision, RiskState, UserSettings
from tests.integration.test_trading_api import RISK, _user, advance, live, market, order_body, process  # noqa: F401
from tests.integration.trading_support import make_candle, make_instrument, next_bar

D = Decimal
V1 = "/api/v1"
PATHS = ["/portfolio/summary", "/portfolio/equity-curve", "/portfolio/trades", "/portfolio/trades/1", "/portfolio/performance",
         "/risk/overview", "/market/quotes", "/settings"]


def get(c, path, h, **params):
    r = c.get(V1 + path, headers=h, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def buy(c, db, market, h, price="100", **over):
    r = c.post(f"{V1}/orders", json=order_body(market[1].id, **over), headers=h)
    assert r.status_code == 201 and r.json()["order"]["status"] == "PENDING", r.text
    advance(c, db, market, price)
    process(c, h)
    return r.json()["order"]


def sell(c, db, market, h, price, qty=10, cid="exit-1"):
    body = {"client_order_id": cid, "instrument_id": market[1].id, "side": "SELL", "order_type": "MARKET", "quantity": qty}
    r = c.post(f"{V1}/orders", json=body, headers=h)
    assert r.status_code == 201 and r.json()["order"]["status"] == "PENDING", r.text
    advance(c, db, market, price)
    process(c, h)


@pytest.mark.parametrize("path", PATHS)
def test_reports_require_authentication(client, path):
    assert client.get(V1 + path).status_code == 401


def test_a_new_account_reports_nothing_invented(live, market):  # noqa: F811
    h = _user(live, risk=False)
    s = get(live, "/portfolio/summary", h)
    assert s["holdings"] == [] and D(s["equity"]) == D(s["cash_balance"]) == D(100000) and D(s["total_pnl"]) == 0
    assert get(live, "/portfolio/trades", h)["items"] == []
    assert get(live, "/portfolio/equity-curve", h)["points"] == []
    p = get(live, "/portfolio/performance", h)
    assert p["closed_trades"] == 0 and p["win_rate_pct"] is None and p["profit_factor"] is None
    r = get(live, "/risk/overview", h)
    assert r["limits"] is None and r["utilisation"] == [] and "RISK_SETTINGS_NOT_CONFIGURED" in r["entries_blocked_by"]


def test_an_open_then_closed_trade_is_reported_from_its_fills(live, db, market):  # noqa: F811
    h = _user(live)
    order = buy(live, db, market, h, take_profit_price="130")
    trade = get(live, "/portfolio/trades", h)["items"][0]
    fill = db.scalar(select(Fill))
    assert trade["status"] == "OPEN" and trade["id"] == fill.id and trade["order_ids"] == [order["id"]]
    assert D(trade["entry_price"]) == fill.price and trade["exit_price"] is None and trade["net_pnl"] is not None
    assert D(trade["stop_loss_price"]) == 95 and D(trade["take_profit_price"]) == 130 and trade["mark_kind"] == "EXECUTION_ELIGIBLE"
    s = get(live, "/portfolio/summary", h)
    holding = s["holdings"][0]
    assert D(trade["unrealized_pnl"]) == D(holding["unrealized_pnl"]) == 10 * (D(100) - fill.price)
    assert D(s["equity"]) == D(s["cash_balance"]) + D(holding["market_value"]) and s["valuation_basis"] == "EXECUTION_ELIGIBLE"

    sell(live, db, market, h, "110")
    db.expire_all()
    fills = list(db.scalars(select(Fill).order_by(Fill.id)))
    page = get(live, "/portfolio/trades", h, status="CLOSED")
    trade = page["items"][0]
    net = sum((f.realized_pnl or 0) - f.fee for f in fills)
    assert (page["count"], page["open_count"], page["closed_count"]) == (1, 0, 1)
    assert trade["outcome"] == "WIN" and trade["exit_reason"] == "MANUAL" and D(trade["net_pnl"]) == net
    risk = db.scalar(select(RiskDecision).order_by(RiskDecision.id))
    assert D(trade["risk_amount"]) == risk.risk_amount and D(trade["r_multiple"]) == (net / risk.risk_amount).quantize(D("0.0001"))
    detail = get(live, f"/portfolio/trades/{trade['id']}", h)
    assert [f["id"] for f in detail["fills"]] == [f.id for f in fills]
    s = get(live, "/portfolio/summary", h)
    assert s["holdings"] == [] and D(s["total_pnl"]) == net
    p = get(live, "/portfolio/performance", h)
    assert p["winning_trades"] == 1 and D(p["net_pnl"]) == net and p["current_streak"] == {"outcome": "WIN", "length": 1}
    curve = get(live, "/portfolio/equity-curve", h)["points"]
    assert D(curve[-1]["equity"]) == D(s["equity"])


def test_a_stop_loss_exit_names_its_reason(live, db, market):  # noqa: F811
    h = _user(live)
    buy(live, db, market, h)
    advance(live, db, market, "96", low="94")
    assert len(live.post(f"{V1}/exchange/protective-exits", headers=h).json()["submitted_exits"]) == 1
    advance(live, db, market, "94")
    process(live, h)
    trade = get(live, "/portfolio/trades", h)["items"][0]
    assert trade["exit_reason"] == "STOP_LOSS" and trade["outcome"] == "LOSS"


def test_outside_market_hours_values_use_the_labelled_last_close(live, db, market):  # noqa: F811
    h = _user(live)
    buy(live, db, market, h)
    live.app.state.clock.now += timedelta(hours=12)
    assert live.get(f"{V1}/portfolio", headers=h).json()["equity"] is None  # the enforced valuation stays strict
    s = get(live, "/portfolio/summary", h)
    assert s["valuation_basis"] == "LAST_ARCHIVED_CLOSE" and D(s["holdings"][0]["mark_price"]) == 100
    assert "STALE" in s["holdings"][0]["mark_note"]
    r = get(live, "/risk/overview", h)
    assert r["valuation_basis"] == "LAST_ARCHIVED_CLOSE" and any(b.startswith("EQUITY_UNDETERMINED") for b in r["entries_blocked_by"])


def test_the_equity_curve_marks_each_session_and_leaves_gaps(live, db, market):  # noqa: F811
    provider, inst = market
    h = _user(live)
    buy(live, db, market, h)
    clock = live.app.state.clock
    other = make_instrument(db, "OTHER")
    clock.now += timedelta(days=1)
    make_candle(db, provider, inst, "90", end=clock.now)
    clock.now += timedelta(days=2)
    make_candle(db, provider, inst, "120", end=clock.now)
    make_candle(db, provider, other, "50", end=clock.now - timedelta(days=1))  # not held: no session of its own
    clock.now += timedelta(minutes=1)  # the provider's bar is observed 30 seconds after it ends
    c = get(live, "/portfolio/equity-curve", h)["points"]
    assert len(c) == 3
    cash = D(c[0]["cash"])
    assert [D(p["equity"]) for p in c] == [cash + 1000, cash + 900, cash + 1200]
    assert D(c[1]["drawdown_pct"]) == ((100000 - cash - 900) * 100 / 100000).quantize(D("0.0001")) and D(c[2]["drawdown_pct"]) == 0


def test_risk_overview_reports_utilisation_and_alerts(live, db, market):  # noqa: F811
    h = _user(live)
    buy(live, db, market, h, quantity=170)
    r = get(live, "/risk/overview", h)
    use = {u["limit"]: u for u in r["utilisation"]}
    held = D(get(live, "/portfolio/summary", h)["holdings"][0]["allocation_pct"])
    assert D(use["max_position_allocation_pct"]["used_pct"]) == held
    assert use["max_position_allocation_pct"]["status"] == "APPROACHING" and use["max_drawdown_pct"]["status"] == "OK"
    live.post(f"{V1}/orders", json=order_body(market[1].id, client_order_id="no-stop", stop_loss_price=None), headers=h)
    live.post(f"{V1}/risk/kill-switch", json={"engaged": True, "reason": "test"}, headers=h)
    kinds = [a["kind"] for a in get(live, "/risk/overview", h)["alerts"]]
    assert "KILL_SWITCH_ENGAGED" in kinds and "LIMIT_APPROACHING" in kinds and "ORDER_REJECTED" in kinds


def test_changed_limits_are_used_by_the_next_order(live, db, market):  # noqa: F811
    h = _user(live)
    body = order_body(market[1].id, quantity=100)
    assert live.post(f"{V1}/orders/preview", json=body, headers=h).json()["approved_quantity"] == 100
    assert live.put(f"{V1}/risk/settings", json={**RISK, "max_position_allocation_pct": "5"}, headers=h).status_code == 200
    preview = live.post(f"{V1}/orders/preview", json=body, headers=h).json()
    placed = live.post(f"{V1}/orders", json=body, headers=h).json()
    assert preview["outcome"] == "RESIZED" and preview["approved_quantity"] == preview["max_quantity"] < 50
    assert placed["order"]["quantity"] == preview["approved_quantity"]


def test_preview_matches_the_order_and_stores_nothing(live, db, market):  # noqa: F811
    h = _user(live)
    body = order_body(market[1].id)
    p = live.post(f"{V1}/orders/preview", json=body, headers=h)
    assert p.status_code == 200, p.text
    p = p.json()
    assert p["accepted"] and D(p["estimated_total_charges"]) == sum(map(D, p["estimated_charges"].values())) > 0
    assert [db.scalar(select(func.count()).select_from(m)) for m in (Order, RiskDecision, RiskState)] == [0, 0, 0]
    assert D(get(live, "/portfolio/summary", h)["reserved_cash"]) == 0
    order = live.post(f"{V1}/orders", json=body, headers=h).json()["order"]
    assert order["status"] == "PENDING" and D(order["reserved_cash"]) == D(p["required_cash"])


def test_preview_reports_refusals(live, db, market):  # noqa: F811
    h = _user(live)
    no_stop = live.post(f"{V1}/orders/preview", json=order_body(market[1].id, stop_loss_price=None), headers=h).json()
    assert not no_stop["accepted"] and no_stop["approved_quantity"] == 0 and no_stop["reasons"][0].startswith("STOP_LOSS_REQUIRED")
    short = {"client_order_id": "x", "instrument_id": market[1].id, "side": "SELL", "order_type": "MARKET", "quantity": 1}
    assert "INSUFFICIENT_POSITION" in live.post(f"{V1}/orders/preview", json=short, headers=h).json()["reasons"][0]
    assert live.post(f"{V1}/orders/preview", json=order_body(999999), headers=h).status_code == 422
    assert live.post(f"{V1}/orders/preview", json=short).status_code == 401


def test_quotes_compare_with_the_previous_session(live, db, market):  # noqa: F811
    h = _user(live)
    clock = live.app.state.clock
    make_instrument(db, "EMPTY")
    clock.now += timedelta(days=1)
    next_bar(db, *market, clock, "104", "105", high="106", low="103")
    board = get(live, "/market/quotes", h)
    q = {x["symbol"]: x for x in board["quotes"]}
    t = q["TESTCO"]
    assert [D(t[k]) for k in ("last_price", "open", "high", "low", "previous_close", "change", "change_pct")] == [105, 104, 106, 103, 100, 5, 5]
    assert board["market_open"] is True and q["EMPTY"]["last_price"] is None and q["EMPTY"]["change"] is None


def test_reports_are_isolated_between_users(live, db, market):  # noqa: F811
    a, b = _user(live), _user(live)
    buy(live, db, market, a)
    trade = get(live, "/portfolio/trades", a)["items"][0]
    assert live.get(f"{V1}/portfolio/trades/{trade['id']}", headers=b).status_code == 404
    assert get(live, "/portfolio/trades", b)["count"] == 0 and get(live, "/portfolio/summary", b)["holdings"] == []
    assert get(live, "/portfolio/equity-curve", b)["points"] == [] and D(get(live, "/risk/overview", b)["gross_exposure"]) == 0


# ---- settings --------------------------------------------------------------------------------------------------


def test_settings_default_then_persist_per_user(client, make_user, db):
    (_, a), (_, b) = make_user(), make_user()
    defaults = get(client, "/settings", a)
    assert defaults["number_format"] == "INDIAN" and defaults["display_name"] is None and defaults["confirm_orders"] is True
    new = {**defaults, "display_name": "  Asha ", "default_order_quantity": 5, "default_order_type": "LIMIT", "confirm_orders": False}
    saved = client.put(f"{V1}/settings", json=new, headers=a)
    assert saved.status_code == 200 and saved.json()["display_name"] == "Asha"
    assert get(client, "/settings", a) == saved.json() and get(client, "/settings", b) == defaults
    client.put(f"{V1}/settings", json=saved.json(), headers=a)
    assert db.scalar(select(func.count()).select_from(UserSettings)) == 1
    assert db.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.event_type == "settings.saved")) == 1


@pytest.mark.parametrize("over", [{"number_format": "X"}, {"default_order_quantity": 0}, {"default_order_type": "STOP"},
                                  {"max_drawdown_pct": "5"}, {"display_name": "x" * 81}])
def test_settings_are_validated(client, make_user, over):
    _, h = make_user()
    assert client.put(f"{V1}/settings", json={**get(client, "/settings", h), **over}, headers=h).status_code == 422
