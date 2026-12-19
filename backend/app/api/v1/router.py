from fastapi import APIRouter

from app.api.v1 import account, agent, auth, backtests, explanations, journal, market, operator, reports, settings, system, trading

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(account.router)
api_router.include_router(market.router)
api_router.include_router(trading.router)
api_router.include_router(reports.router)
api_router.include_router(settings.router)
api_router.include_router(operator.router)
api_router.include_router(backtests.router)
api_router.include_router(agent.router)
api_router.include_router(explanations.router)
api_router.include_router(journal.router)
api_router.include_router(system.router)
