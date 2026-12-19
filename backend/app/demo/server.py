"""The application itself, on the simulation's database and clock, plus the replay controls and the labelled UI.

Listens on 127.0.0.1 only. No market-data provider is registered, so nothing can be downloaded during a simulation.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import select
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import JSONResponse

from app.api.v1.deps import _bearer
from app.core.config import Settings
from app.core.security import InvalidTokenError, create_access_token, decode_access_token
from app.db.models import User
from app.demo.cluster import assert_isolated
from app.demo.prepare import USER_EMAIL
from app.demo.replay import Replay, ReplayRefused
from app.main import create_app
from app.marketdata.providers.registry import ProviderRegistry

router = APIRouter(prefix="/api/v1/demo", tags=["demo"])


def _replay(request: Request) -> Replay:
    return request.app.state.replay


@router.get("/state")
def state(replay: Replay = Depends(_replay)) -> dict:
    return replay.state()


@router.post("/session")
def session(replay: Replay = Depends(_replay)) -> dict:
    """Signs the presenter in to the one demo account; only this computer can reach the server."""
    with replay.factory() as s:
        user = s.scalar(select(User).where(User.email == USER_EMAIL))
        return {"access_token": create_access_token(user.id, replay.settings)}


def signed_in(credentials=Depends(_bearer), replay: Replay = Depends(_replay)) -> None:
    """Checks the token without a database session: a reset replaces the database under it."""
    try:
        decode_access_token(credentials.credentials if credentials else "", replay.settings)
    except InvalidTokenError:
        raise HTTPException(401, "Not authenticated") from None


class SpeedBody(BaseModel):
    speed: int


def _act(replay: Replay, action, *args) -> dict:
    try:
        action(*args)
    except ReplayRefused as exc:
        raise HTTPException(409, str(exc)) from None
    return replay.state()


@router.post("/speed", dependencies=[Depends(signed_in)])
def speed(body: SpeedBody, replay: Replay = Depends(_replay)) -> dict:
    return _act(replay, replay.set_speed, body.speed)


@router.post("/{action}", dependencies=[Depends(signed_in)])
def control(action: str, replay: Replay = Depends(_replay)) -> dict:
    if action not in ("start", "pause", "resume", "stop", "reset"):
        raise HTTPException(404, "Not Found")
    return _act(replay, getattr(replay, action))


class ResetGate:
    """While "Start over" replaces the database, every other API call is answered with a plain 503."""

    def __init__(self, app, replay: Replay):
        self.app, self.replay = app, replay

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        if scope["type"] == "http" and self.replay.status == "RESETTING" and path.startswith("/api/") and path != "/api/v1/demo/state":
            return await JSONResponse({"detail": "The simulation is starting over."}, 503)(scope, receive, send)
        await self.app(scope, receive, send)


class Ui(StaticFiles):
    """The built UI; its client-side routes (/dashboard, ...) all serve index.html."""

    async def get_response(self, path: str, scope):
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or path.replace("\\", "/").startswith(("api/", "assets/")):
                raise
            path, response = "index.html", await super().get_response("index.html", scope)
        if path in (".", "index.html"):
            response.headers["Cache-Control"] = "no-cache"
        return response


def create_demo_app(settings: Settings, replay: Replay, ui: Path) -> FastAPI:
    assert_isolated(settings)
    # The clock object is replaced on reset, so it is looked up on every call.
    app = create_app(settings, ProviderRegistry({}), clock=lambda: replay.clock())
    app.state.replay = replay
    app.include_router(router)
    app.mount("/", Ui(directory=ui, html=True))
    app.add_middleware(ResetGate, replay=replay)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    return app
