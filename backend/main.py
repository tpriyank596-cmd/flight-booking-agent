from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, WebSocket
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from google.genai import types
from pydantic import BaseModel

from .booking_engine import (
    SessionBookingState,
    build_booking_system_instruction,
    cancel_booking_by_pnr,
    create_session_booking_state,
    execute_booking_tool,
    get_all_bookings,
    get_booking_tool_declarations,
    get_missing_required_fields,
)
from .flight_catalog import FEATURED_FLIGHTS, search_flight_inventory
from .live_agent import create_gemini_client, handle_live_voice_websocket

load_dotenv()

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"

app = FastAPI(title="Meridian Air Voice Flight Booking API")


@dataclass
class TextChatSession:
    history: list[types.Content] = field(default_factory=list)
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
        "hasApiKey": bool(os.getenv("GEMINI_API_KEY")),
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
def chat_turn(body: ChatRequest) -> dict[str, Any]:
    user_message = body.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message is required.")

    session_id = body.sessionId.strip() or "default"
    chat_session = _get_or_create_text_session(session_id)
    if body.uiConfirmed:
        chat_session.state.ui_confirmed = True

    try:
        client = create_gemini_client()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    tools = [
        types.Tool(
            function_declarations=get_booking_tool_declarations(non_blocking=False)
        )
    ]

    chat_session.history.append(
        types.Content(role="user", parts=[types.Part.from_text(text=user_message)])
    )

    new_activities: list[dict[str, Any]] = []
    latest_flights: list[dict[str, Any]] | None = None
    latest_booking: dict[str, Any] | None = None
    reply_text = ""

    try:
        for _ in range(6):
            response = client.models.generate_content(
                model="gemini-4-hydrogen",
                contents=chat_session.history,
                config=types.GenerateContentConfig(
                    system_instruction=build_booking_system_instruction(today_iso),
                    tools=tools,
                    thinking_config=types.ThinkingConfig(
                        thinking_level=types.ThinkingLevel.LOW
                    ),
                ),
            )

            candidates = response.candidates or []
            if candidates and candidates[0].content:
                chat_session.history.append(candidates[0].content)

            calls = response.function_calls or []
            if not calls:
                reply_text = (response.text or "").strip()
                break

            response_parts: list[types.Part] = []
            for call in calls:
                call_name = call.name or "update_booking_draft"
                call_args = dict(call.args or {})
                outcome = execute_booking_tool(chat_session.state, call_name, call_args)
                new_activities.append(outcome["activity"])
                if "flights" in outcome:
                    latest_flights = outcome["flights"]
                if "confirmedBooking" in outcome:
                    latest_booking = outcome["confirmedBooking"]

                response_parts.append(
                    types.Part(
                        function_response=types.FunctionResponse(
                            id=call.id,
                            name=call_name,
                            response=outcome["response"],
                        )
                    )
                )

            chat_session.history.append(
                types.Content(role="user", parts=response_parts)
            )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    payload: dict[str, Any] = {
        "reply": reply_text or "I have updated your reservation details.",
        "draft": chat_session.state.draft,
        "missingFields": get_missing_required_fields(chat_session.state.draft),
        "confirmationSummary": chat_session.state.confirmation_summary,
        "toolActivities": new_activities,
        "bookings": get_all_bookings(),
    }
    if latest_flights is not None:
        payload["flights"] = latest_flights
    if latest_booking is not None:
        payload["confirmedBooking"] = latest_booking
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
