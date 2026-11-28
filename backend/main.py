from __future__ import annotations

import asyncio
import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, WebSocket
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import duffel_client
from .booking_engine import (
    SessionBookingState,
    cancel_booking_by_pnr,
    create_session_booking_state,
    execute_booking_tool,
    get_all_bookings,
    get_missing_required_fields,
    note_agent_output,
    note_user_input,
)
from .flight_catalog import FEATURED_FLIGHTS, search_flight_inventory
from .nvidia_llm import create_llm_client, get_nvidia_api_key, initial_messages, run_agent_turn
from .nvidia_voice import handle_live_voice_websocket

load_dotenv()

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"

app = FastAPI(title="Meridian Air Voice Flight Booking API")


@dataclass
class TextChatSession:
    history: list[dict[str, Any]] = field(default_factory=list)
    state: SessionBookingState = field(default_factory=create_session_booking_state)


_text_sessions: dict[str, TextChatSession] = {}


def _get_or_create_text_session(session_id: str) -> TextChatSession:
    if session_id not in _text_sessions:
        _text_sessions[session_id] = TextChatSession()
    return _text_sessions[session_id]


class ChatRequest(BaseModel):
    sessionId: str = "default"
    message: str
    uiConfirmed: bool = False


class ResetRequest(BaseModel):
    sessionId: str = "default"


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "ok": True,
        "backend": "python",
        "hasApiKey": bool(get_nvidia_api_key()),
        "llmProvider": "nvidia",
        "flightData": "duffel" if duffel_client.is_enabled() else "demo",
    }


@app.get("/api/flights")
def list_flights(
    origin: str = Query(default=""),
    destination: str = Query(default=""),
) -> dict[str, Any]:
    orig = origin.strip()
    dest = destination.strip()
    if orig and dest:
        return {"flights": search_flight_inventory(orig, dest)}
    return {"flights": FEATURED_FLIGHTS}


@app.get("/api/bookings")
def list_bookings() -> dict[str, Any]:
    return {"bookings": get_all_bookings()}


@app.delete("/api/bookings/{pnr}")
def delete_booking(pnr: str) -> dict[str, Any]:
    updated = cancel_booking_by_pnr(pnr)
    if not updated:
        raise HTTPException(status_code=404, detail="Booking reference not found.")
    return {"booking": updated, "bookings": get_all_bookings()}


@app.post("/api/chat/reset")
def reset_chat(body: ResetRequest) -> dict[str, Any]:
    session_id = body.sessionId.strip() or "default"
    _text_sessions.pop(session_id, None)
    fresh = _get_or_create_text_session(session_id)
    return {
        "ok": True,
        "draft": fresh.state.draft,
        "missingFields": get_missing_required_fields(fresh.state.draft),
    }


@app.post("/api/chat")
async def chat_turn(body: ChatRequest) -> dict[str, Any]:
    user_message = body.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message is required.")

    session_id = body.sessionId.strip() or "default"
    chat_session = _get_or_create_text_session(session_id)
    # The previous assistant reply was the readback, so this message is the answer.
    note_user_input(chat_session.state)
    if body.uiConfirmed:
        chat_session.state.ui_confirmed = True

    try:
        client = create_llm_client()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    if not chat_session.history:
        today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        chat_session.history = initial_messages(today_iso, voice=False)
    base_len = len(chat_session.history)
    chat_session.history.append({"role": "user", "content": user_message})

    new_activities: list[dict[str, Any]] = []
    latest: dict[str, Any] = {}

    async def run_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
        return await asyncio.to_thread(execute_booking_tool, chat_session.state, name, args)

    async def on_tool_outcome(outcome: dict[str, Any]) -> None:
        new_activities.append(outcome["activity"])
        if "flights" in outcome:
            latest["flights"] = outcome["flights"]
        if "confirmedBooking" in outcome:
            latest["confirmedBooking"] = outcome["confirmedBooking"]

    try:
        reply_text = await run_agent_turn(
            client, chat_session.history, run_tool, on_tool_outcome=on_tool_outcome
        )
    except Exception as exc:
        # Drop the half-finished turn so the history stays valid for the next message.
        del chat_session.history[base_len:]
        raise HTTPException(status_code=502, detail=f"NVIDIA model error: {exc}") from exc

    if reply_text:
        note_agent_output(chat_session.state)

    payload: dict[str, Any] = {
        "reply": reply_text or "I have updated your reservation details.",
        "draft": chat_session.state.draft,
        "missingFields": get_missing_required_fields(chat_session.state.draft),
        "confirmationSummary": chat_session.state.confirmation_summary,
        "toolActivities": new_activities,
        "bookings": get_all_bookings(),
    }
    payload.update(latest)
    return payload


@app.websocket("/live")
async def live_voice_endpoint(websocket: WebSocket) -> None:
    await handle_live_voice_websocket(websocket)


# Serve built Vite frontend in production when dist/ exists
if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")
    src_assets_dir = DIST_DIR / "src" / "assets"
    if src_assets_dir.exists():
        app.mount(
            "/src/assets",
            StaticFiles(directory=str(src_assets_dir)),
            name="src-assets",
        )

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        candidate = DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(DIST_DIR / "index.html"))
