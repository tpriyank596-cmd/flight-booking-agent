from __future__ import annotations

import asyncio
import base64
import json
import os
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from .booking_engine import (
    build_booking_system_instruction,
    create_session_booking_state,
    execute_booking_tool,
    get_all_bookings,
    get_booking_tool_declarations,
    get_missing_required_fields,
    NON_BLOCKING_TOOLS,
    note_agent_output,
    note_user_input,
)
from .flight_catalog import find_flight_by_id_or_number

ALLOWED_VOICES = {"Zephyr", "Kore", "Puck", "Charon", "Fenrir"}


def create_gemini_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets."
        )
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(headers={"User-Agent": "aistudio-build"}),
    )


async def _safe_send_json(ws: WebSocket, payload: dict[str, Any]) -> None:
    try:
        await ws.send_json(payload)
    except Exception:
        pass


async def handle_live_voice_websocket(websocket: WebSocket) -> None:
    await websocket.accept()

    requested_voice = websocket.query_params.get("voice") or "Zephyr"
    voice_name = requested_voice if requested_voice in ALLOWED_VOICES else "Zephyr"

    session_state = create_session_booking_state()
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    try:
        client = create_gemini_client()
    except Exception as exc:
        await _safe_send_json(websocket, {"type": "error", "message": str(exc)})
        await websocket.close()
        return

    live_config = types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
            )
        ),
        thinking_config=types.ThinkingConfig(
            thinking_level=types.ThinkingLevel.MEDIUM,
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
        tools=[
            types.Tool(
                function_declarations=get_booking_tool_declarations(non_blocking=True)
            )
        ],
        system_instruction=types.Content(
            parts=[types.Part.from_text(text=build_booking_system_instruction(today_iso))]
        ),
    )

    stop_event = asyncio.Event()
    tool_lock = asyncio.Lock()

    async def run_tool(name: str, args: dict[str, Any]) -> dict[str, Any]:
        # Tools may call Duffel over HTTP: run them in a thread so audio keeps
        # flowing, one at a time so they never edit the session state together.
        async with tool_lock:
            return await asyncio.to_thread(execute_booking_tool, session_state, name, args)

    try:
        async with client.aio.live.connect(
            model="gemini-3.8-live-extended-thinking",
            config=live_config,
        ) as session:
            await _safe_send_json(
                websocket,
                {
                    "type": "session_ready",
                    "voiceName": voice_name,
                    "draft": session_state.draft,
                    "missingFields": get_missing_required_fields(session_state.draft),
                    "bookings": get_all_bookings(),
                },
            )

            async def forward_gemini_to_client() -> None:
                try:
                    while not stop_event.is_set():
                        async for message in session.receive():
                            if stop_event.is_set():
                                break

                            content = message.server_content
                            if content is not None:
                                if (
                                    content.input_transcription
                                    and content.input_transcription.text
                                ):
                                    note_user_input(session_state)
                                    await _safe_send_json(
                                        websocket,
                                        {
                                            "type": "input_transcript",
                                            "text": content.input_transcription.text,
                                        },
                                    )

                                if (
                                    content.output_transcription
                                    and content.output_transcription.text
                                ):
                                    note_agent_output(session_state)
                                    await _safe_send_json(
                                        websocket,
                                        {
                                            "type": "output_transcript",
                                            "text": content.output_transcription.text,
                                        },
                                    )

                                if content.model_turn and content.model_turn.parts:
                                    for part in content.model_turn.parts:
                                        if part.inline_data and part.inline_data.data:
                                            raw_bytes = part.inline_data.data
                                            b64_audio = (
                                                base64.b64encode(raw_bytes).decode("ascii")
                                                if isinstance(raw_bytes, (bytes, bytearray))
                                                else str(raw_bytes)
                                            )
                                            await _safe_send_json(
                                                websocket,
                                                {"type": "audio", "data": b64_audio},
                                            )

                                if content.interrupted:
                                    await _safe_send_json(
                                        websocket, {"type": "interrupted"}
                                    )

                                if content.turn_complete:
                                    await _safe_send_json(
                                        websocket, {"type": "turn_complete"}
                                    )

                                status = content.interaction_status
                                if status == types.InteractionStatus.IN_PROGRESS:
                                    await _safe_send_json(
                                        websocket,
                                        {
                                            "type": "interaction_status",
                                            "status": "IN_PROGRESS",
                                        },
                                    )
                                elif status == types.InteractionStatus.IDLE:
                                    await _safe_send_json(
                                        websocket,
                                        {
                                            "type": "interaction_status",
                                            "status": "IDLE",
                                        },
                                    )

                            tool_call = message.tool_call
                            if tool_call and tool_call.function_calls:
                                for call in tool_call.function_calls:
                                    call_name = call.name or "update_booking_draft"
                                    call_args = dict(call.args or {})
                                    outcome = await run_tool(call_name, call_args)

                                    payload: dict[str, Any] = {
                                        "type": "tool_activity",
                                        "activity": outcome["activity"],
                                        "draft": session_state.draft,
                                        "missingFields": get_missing_required_fields(
                                            session_state.draft
                                        ),
                                        "confirmationSummary": session_state.confirmation_summary,
                                    }
                                    if "flights" in outcome:
                                        payload["flights"] = outcome["flights"]
                                    if "confirmedBooking" in outcome:
                                        payload["confirmedBooking"] = outcome[
                                            "confirmedBooking"
                                        ]

                                    await _safe_send_json(websocket, payload)

                                    # Scheduling only applies to non-blocking tools; the
                                    # blocking ones are answered before the model speaks.
                                    scheduling_kwargs: dict[str, Any] = (
                                        {
                                            "scheduling": types.FunctionResponseScheduling.WHEN_IDLE
                                        }
                                        if call_name in NON_BLOCKING_TOOLS
                                        else {}
                                    )
                                    await session.send_tool_response(
                                        function_responses=[
                                            types.FunctionResponse(
                                                id=call.id,
                                                name=call_name,
                                                response=outcome["response"],
                                                **scheduling_kwargs,
                                            )
                                        ]
                                    )
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    if not stop_event.is_set():
                        await _safe_send_json(
                            websocket, {"type": "error", "message": str(exc)}
                        )
                finally:
                    stop_event.set()

            async def forward_client_to_gemini() -> None:
                try:
                    while not stop_event.is_set():
                        raw_text = await websocket.receive_text()
                        try:
                            parsed = json.loads(raw_text)
                        except json.JSONDecodeError:
                            continue

                        msg_type = parsed.get("type")

                        if msg_type == "audio" and isinstance(parsed.get("data"), str):
                            pcm_bytes = base64.b64decode(parsed["data"])
                            await session.send_realtime_input(
                                audio=types.Blob(
                                    data=pcm_bytes,
                                    mime_type="audio/pcm;rate=16000",
                                )
                            )
                            continue

                        if msg_type == "kickoff":
                            route_hint = parsed.get("routeHint")
                            hint_suffix = (
                                f" The traveler already clicked on route interest: {route_hint.strip()}. "
                                "Acknowledge that route warmly and ask for their preferred travel dates, "
                                "trip type, passenger count, and cabin class."
                                if isinstance(route_hint, str) and route_hint.strip()
                                else ""
                            )
                            await session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[
                                        types.Part.from_text(
                                            text=(
                                                "[Call connected. Greet the traveler warmly as Sarah "
                                                "from Meridian Air and ask how you can help book their "
                                                f"flight today.{hint_suffix}]"
                                            )
                                        )
                                    ],
                                ),
                                turn_complete=True,
                            )
                            continue

                        if msg_type == "text":
                            user_text = parsed.get("text")
                            if isinstance(user_text, str) and user_text.strip():
                                note_user_input(session_state)
                                await session.send_client_content(
                                    turns=types.Content(
                                        role="user",
                                        parts=[types.Part.from_text(text=user_text.strip())],
                                    ),
                                    turn_complete=True,
                                )
                            continue

                        if msg_type == "select_flight" and isinstance(
                            parsed.get("flightId"), str
                        ):
                            flight_id = parsed["flightId"]
                            flight = next(
                                (
                                    f
                                    for f in session_state.last_search_results
                                    if f["id"] == flight_id
                                ),
                                None,
                            ) or find_flight_by_id_or_number(flight_id)

                            if flight:
                                outcome = await run_tool(
                                    "update_booking_draft",
                                    {"selectedFlightId": flight["id"]},
                                )
                                await _safe_send_json(
                                    websocket,
                                    {
                                        "type": "tool_activity",
                                        "activity": outcome["activity"],
                                        "draft": session_state.draft,
                                        "missingFields": get_missing_required_fields(
                                            session_state.draft
                                        ),
                                        "confirmationSummary": session_state.confirmation_summary,
                                    },
                                )
                                await session.send_client_content(
                                    turns=types.Content(
                                        role="user",
                                        parts=[
                                            types.Part.from_text(
                                                text=(
                                                    f"I have selected flight {flight['flightNumber']} "
                                                    f"from {flight['originCity']} ({flight['originCode']}) "
                                                    f"to {flight['destinationCity']} ({flight['destinationCode']}) "
                                                    f"departing at {flight['departureTime']}."
                                                )
                                            )
                                        ],
                                    ),
                                    turn_complete=True,
                                )
                            continue

                        if msg_type == "confirm_booking_ui":
                            session_state.ui_confirmed = True
                            await session.send_client_content(
                                turns=types.Content(
                                    role="user",
                                    parts=[
                                        types.Part.from_text(
                                            text=(
                                                "Yes, I have reviewed every detail on the confirmation "
                                                "summary and I explicitly confirm. Please call book_flight "
                                                "now to complete my booking."
                                            )
                                        )
                                    ],
                                ),
                                turn_complete=True,
                            )
                            continue

                        if msg_type == "reset_draft":
                            fresh = create_session_booking_state()
                            session_state.draft = fresh.draft
                            session_state.last_search_results = []
                            session_state.confirmation_prepared = False
                            session_state.confirmation_summary = None
                            session_state.ui_confirmed = False
                            session_state.readback_started = False
                            session_state.user_replied_after_readback = False
                            await _safe_send_json(
                                websocket,
                                {
                                    "type": "draft_reset",
                                    "draft": session_state.draft,
                                    "missingFields": get_missing_required_fields(
                                        session_state.draft
                                    ),
                                },
                            )
                except WebSocketDisconnect:
                    pass
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    if not stop_event.is_set():
                        await _safe_send_json(
                            websocket, {"type": "error", "message": str(exc)}
                        )
                finally:
                    stop_event.set()

            receive_task = asyncio.create_task(forward_gemini_to_client())
            send_task = asyncio.create_task(forward_client_to_gemini())

            _, pending = await asyncio.wait(
                {receive_task, send_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            stop_event.set()
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)

    except Exception as exc:
        await _safe_send_json(
            websocket,
            {
                "type": "error",
                "message": str(exc) or "Unable to establish Gemini Live voice session.",
            },
        )
    finally:
        await _safe_send_json(websocket, {"type": "session_closed"})
        try:
            await websocket.close()
        except Exception:
            pass
