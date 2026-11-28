"""Live voice relay built on NVIDIA's free hosted models.

Browser mic (16 kHz PCM) -> Riva streaming speech-to-text -> NVIDIA chat model with
the booking tools -> Riva text-to-speech -> browser speaker.

It speaks the same WebSocket protocol as the earlier Gemini relay, so the frontend
hook (useVoiceBookingAgent.ts) works unchanged apart from the audio sample rate.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import os
import queue
import re
import threading
import time
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from typing import Any

import grpc
import riva.client
from fastapi import WebSocket, WebSocketDisconnect

from .booking_engine import (
    create_session_booking_state,
    execute_booking_tool,
    get_all_bookings,
    get_missing_required_fields,
    note_agent_output,
    note_user_input,
)
from .flight_catalog import find_flight_by_id_or_number
from .nvidia_llm import create_llm_client, get_nvidia_api_key, initial_messages, run_agent_turn

logger = logging.getLogger(__name__)

# Values from the "Try API" tabs on build.nvidia.com; override via .env if they change.
RIVA_SERVER = os.getenv("NVIDIA_RIVA_SERVER", "grpc.nvcf.nvidia.com:443")
ASR_FUNCTION_ID = os.getenv("NVIDIA_ASR_FUNCTION_ID", "bb0837de-8c7b-481f-9ec8-ef5663e9c1fa")  # nemotron-asr-streaming
TTS_FUNCTION_ID = os.getenv("NVIDIA_TTS_FUNCTION_ID", "877104f7-e885-42b9-8de8-f6e4c6303969")  # magpie-tts-multilingual
DEFAULT_TTS_VOICE = os.getenv("NVIDIA_TTS_VOICE", "Magpie-Multilingual.EN-US.Aria")
LANGUAGE_CODE = os.getenv("NVIDIA_LANGUAGE_CODE", "en-US")
TTS_SAMPLE_RATE = 22050
MIC_SAMPLE_RATE = 16000

# How long to wait after a final transcript before replying, so one spoken
# thought split into several final results becomes one turn.
END_OF_TURN_SECONDS = 0.6
# Interim speech this long (characters) while the agent talks counts as barge-in.
BARGE_IN_MIN_CHARS = 4

KICKOFF_TEXT = (
    "[Call connected. Greet the traveler warmly as Sarah from Meridian Air and ask how you "
    "can help book their flight today.{hint}]"
)
UI_CONFIRM_TEXT = (
    "Yes, I have reviewed every detail on the confirmation summary and I explicitly confirm. "
    "Please call book_flight now to complete my booking."
)

_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
_MARKDOWN = re.compile(r"[*_#`>|]+")


def _riva_auth(function_id: str) -> riva.client.Auth:
    return riva.client.Auth(
        uri=RIVA_SERVER,
        use_ssl=True,
        metadata_args=[
            ["function-id", function_id],
            ["authorization", f"Bearer {get_nvidia_api_key()}"],
        ],
    )


def _speakable(text: str) -> str:
    return " ".join(_MARKDOWN.sub(" ", text).split())


class StreamingRecognizer:
    """Runs Riva streaming ASR in a background thread, restarting the stream if it drops."""

    FATAL = {grpc.StatusCode.UNAUTHENTICATED, grpc.StatusCode.PERMISSION_DENIED, grpc.StatusCode.NOT_FOUND}

    def __init__(
        self,
        on_result: Callable[[str, bool], None],
        on_fatal: Callable[[str], None],
    ) -> None:
        self._on_result = on_result
        self._on_fatal = on_fatal
        self._audio: queue.Queue[bytes | None] = queue.Queue(maxsize=500)
        self._closed = threading.Event()
        self._thread = threading.Thread(target=self._run, name="riva-asr", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def push(self, pcm: bytes) -> None:
        if self._closed.is_set():
            return
        with contextlib.suppress(queue.Full):
            self._audio.put_nowait(pcm)

    def close(self) -> None:
        self._closed.set()
        with contextlib.suppress(queue.Full):
            self._audio.put_nowait(None)

    def _chunks(self) -> Iterator[bytes]:
        while not self._closed.is_set():
            item = self._audio.get()
            if item is None:
                return
            yield item

    def _run(self) -> None:
        service = riva.client.ASRService(_riva_auth(ASR_FUNCTION_ID))
        config = riva.client.StreamingRecognitionConfig(
            config=riva.client.RecognitionConfig(
                encoding=riva.client.AudioEncoding.LINEAR_PCM,
                sample_rate_hertz=MIC_SAMPLE_RATE,
                language_code=LANGUAGE_CODE,
                max_alternatives=1,
                enable_automatic_punctuation=True,
                audio_channel_count=1,
            ),
            interim_results=True,
        )
        backoff = 0.5
        while not self._closed.is_set():
            try:
                for response in service.streaming_response_generator(
                    audio_chunks=self._chunks(), streaming_config=config
                ):
                    backoff = 0.5
                    for result in response.results:
                        if result.alternatives:
                            self._on_result(result.alternatives[0].transcript, bool(result.is_final))
            except grpc.RpcError as exc:
                if self._closed.is_set():
                    return
                if exc.code() in self.FATAL:
                    self._on_fatal(f"NVIDIA speech recognition refused the request: {exc.details()}")
                    return
                logger.warning("Riva ASR stream dropped (%s); reconnecting", exc.code())
            except Exception:  # noqa: BLE001 - keep listening unless closed
                if self._closed.is_set():
                    return
                logger.exception("Riva ASR stream failed; reconnecting")
            time.sleep(backoff)
            backoff = min(backoff * 2, 5.0)


class VoiceSession:
    def __init__(self, websocket: WebSocket, voice_name: str) -> None:
        self.ws = websocket
        self.voice_name = voice_name
        self.loop = asyncio.get_running_loop()
        self.state = create_session_booking_state()
        today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        self.messages = initial_messages(today_iso, voice=True)
        self.llm = create_llm_client()
        self.tts = riva.client.SpeechSynthesisService(_riva_auth(TTS_FUNCTION_ID))
        self.asr = StreamingRecognizer(self._asr_result_threadsafe, self._fatal_threadsafe)

        self.outbox: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
        self.tool_lock = asyncio.Lock()
        self.turn: asyncio.Task[None] | None = None
        self.turn_cancel: threading.Event | None = None
        self.speaking = False
        self.pending_user_text: list[str] = []
        self.end_of_turn: asyncio.TimerHandle | None = None
        self.closed = asyncio.Event()

    # ---------- outbound ----------

    def send(self, payload: dict[str, Any]) -> None:
        self.outbox.put_nowait(payload)

    async def sender(self) -> None:
        while True:
            payload = await self.outbox.get()
            if payload is None:
                return
            try:
                await self.ws.send_json(payload)
            except Exception:  # noqa: BLE001 - socket closed
                self.closed.set()
                return

    def _drop_queued_audio(self) -> None:
        kept: list[dict[str, Any] | None] = []
        while not self.outbox.empty():
            item = self.outbox.get_nowait()
            if item is None or item.get("type") != "audio":
                kept.append(item)
        for item in kept:
            self.outbox.put_nowait(item)

    def tool_payload(self, outcome: dict[str, Any]) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "type": "tool_activity",
            "activity": outcome["activity"],
            "draft": self.state.draft,
            "missingFields": get_missing_required_fields(self.state.draft),
            "confirmationSummary": self.state.confirmation_summary,
        }
        if "flights" in outcome:
            payload["flights"] = outcome["flights"]
        if "confirmedBooking" in outcome:
            payload["confirmedBooking"] = outcome["confirmedBooking"]
        return payload

    # ---------- tools ----------

    async def run_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        # Tools may call Duffel over HTTP: run in a thread, one at a time.
        async with self.tool_lock:
            return await asyncio.to_thread(execute_booking_tool, self.state, name, args)

    async def on_tool_outcome(self, outcome: dict[str, Any]) -> None:
        self.send(self.tool_payload(outcome))

    # ---------- speech recognition ----------

    def _asr_result_threadsafe(self, text: str, is_final: bool) -> None:
        self.loop.call_soon_threadsafe(self._on_asr_result, text, is_final)

    def _fatal_threadsafe(self, message: str) -> None:
        self.loop.call_soon_threadsafe(self.send, {"type": "error", "message": message})

    def _on_asr_result(self, text: str, is_final: bool) -> None:
        text = text.strip()
        if not text:
            return
        if not is_final:
            if len(text) >= BARGE_IN_MIN_CHARS and self.turn is not None and not self.turn.done():
                self.interrupt()
            return
        self.send({"type": "input_transcript", "text": text + " "})
        note_user_input(self.state)
        self.pending_user_text.append(text)
        if self.end_of_turn:
            self.end_of_turn.cancel()
        self.end_of_turn = self.loop.call_later(END_OF_TURN_SECONDS, self._flush_user_turn)

    def _flush_user_turn(self) -> None:
        self.end_of_turn = None
        text = " ".join(self.pending_user_text).strip()
        self.pending_user_text = []
        if text:
            self.start_turn(text)

    # ---------- turns ----------

    def interrupt(self) -> None:
        if self.turn is not None and not self.turn.done():
            if self.turn_cancel:
                self.turn_cancel.set()
            self.turn.cancel()
            self._drop_queued_audio()
            self.send({"type": "interrupted"})
        self.turn = None

    def start_turn(self, user_text: str) -> None:
        self.interrupt()
        self.messages.append({"role": "user", "content": user_text})
        cancel = threading.Event()
        self.turn_cancel = cancel
        self.turn = asyncio.create_task(self._run_turn(cancel))

    def _synthesize(self, text: str, cancel: threading.Event) -> None:
        responses = self.tts.synthesize_online(
            text,
            voice_name=self.voice_name,
            language_code=LANGUAGE_CODE,
            encoding=riva.client.AudioEncoding.LINEAR_PCM,
            sample_rate_hz=TTS_SAMPLE_RATE,
        )
        for response in responses:
            if cancel.is_set():
                return
            if response.audio:
                payload = {
                    "type": "audio",
                    "data": base64.b64encode(response.audio).decode("ascii"),
                    "sampleRate": TTS_SAMPLE_RATE,
                }
                self.loop.call_soon_threadsafe(self._send_audio_unless_cancelled, payload, cancel)

    def _send_audio_unless_cancelled(self, payload: dict[str, Any], cancel: threading.Event) -> None:
        if not cancel.is_set():
            self.send(payload)

    async def _run_turn(self, cancel: threading.Event) -> None:
        base_len = len(self.messages)
        sentences: asyncio.Queue[str | None] = asyncio.Queue()
        spoken: list[str] = []
        buffer = ""

        async def speaker() -> None:
            while True:
                sentence = await sentences.get()
                if sentence is None or cancel.is_set():
                    return
                text = _speakable(sentence)
                if not text:
                    continue
                spoken.append(text)
                self.send({"type": "output_transcript", "text": text + " "})
                note_agent_output(self.state)
                try:
                    await asyncio.to_thread(self._synthesize, text, cancel)
                except Exception:  # noqa: BLE001 - a failed sentence must not end the call
                    logger.exception("Riva TTS failed for sentence %r", text)

        async def on_text(delta: str) -> None:
            nonlocal buffer
            buffer += delta
            parts = _SENTENCE_END.split(buffer)
            for sentence in parts[:-1]:
                sentences.put_nowait(sentence)
            buffer = parts[-1]

        speaker_task = asyncio.create_task(speaker())
        self.send({"type": "interaction_status", "status": "IN_PROGRESS"})
        try:
            try:
                await run_agent_turn(
                    self.llm,
                    self.messages,
                    self.run_tool,
                    on_text=on_text,
                    on_tool_outcome=self.on_tool_outcome,
                )
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - say something instead of going silent
                logger.exception("NVIDIA LLM turn failed")
                del self.messages[base_len:]
                buffer = "Sorry, I ran into a problem on my side. Could you say that again?"
            if buffer.strip():
                sentences.put_nowait(buffer)
            sentences.put_nowait(None)
            await speaker_task
            self.send({"type": "turn_complete"})
        except asyncio.CancelledError:
            cancel.set()
            speaker_task.cancel()
            self._trim_interrupted_turn(base_len, spoken)
            raise
        finally:
            self.send({"type": "interaction_status", "status": "IDLE"})

    def _trim_interrupted_turn(self, base_len: int, spoken: list[str]) -> None:
        """Keep completed tool calls (e.g. search results) and drop only the unfinished tail,
        so the history stays valid and the model still knows what it already looked up."""
        cut = i = base_len
        while i < len(self.messages):
            msg = self.messages[i]
            if msg.get("role") != "assistant":
                break
            calls = msg.get("tool_calls") or []
            answered = self.messages[i + 1:i + 1 + len(calls)]
            if len(answered) < len(calls) or any(m.get("role") != "tool" for m in answered):
                break
            i += 1 + len(calls)
            cut = i
        kept_text = " ".join(
            m.get("content") or "" for m in self.messages[base_len:cut] if m.get("role") == "assistant"
        )
        del self.messages[cut:]
        unsaid = [s for s in spoken if s not in kept_text]
        self.messages.append(
            {
                "role": "assistant",
                "content": (" ".join(unsaid) + " " if unsaid else "") + "[interrupted by the traveler]",
            }
        )

    # ---------- inbound ----------

    async def handle_client_message(self, parsed: dict[str, Any]) -> None:
        msg_type = parsed.get("type")

        if msg_type == "audio" and isinstance(parsed.get("data"), str):
            self.asr.push(base64.b64decode(parsed["data"]))
            return

        if msg_type == "kickoff":
            route_hint = parsed.get("routeHint")
            hint = (
                f" The traveler already clicked on route interest: {route_hint.strip()}. "
                "Acknowledge that route warmly and ask for their preferred travel dates, "
                "trip type, passenger count, and cabin class."
                if isinstance(route_hint, str) and route_hint.strip()
                else ""
            )
            self.start_turn(KICKOFF_TEXT.format(hint=hint))
            return

        if msg_type == "text":
            text = parsed.get("text")
            if isinstance(text, str) and text.strip():
                note_user_input(self.state)
                self.start_turn(text.strip())
            return

        if msg_type == "select_flight" and isinstance(parsed.get("flightId"), str):
            flight_id = parsed["flightId"]
            flight = next(
                (f for f in self.state.last_search_results if f["id"] == flight_id), None
            ) or find_flight_by_id_or_number(flight_id)
            if flight:
                outcome = await self.run_tool("update_booking_draft", {"selectedFlightId": flight["id"]})
                self.send(self.tool_payload(outcome))
                note_user_input(self.state)
                self.start_turn(
                    f"I have selected flight {flight['flightNumber']} from {flight['originCity']} "
                    f"({flight['originCode']}) to {flight['destinationCity']} "
                    f"({flight['destinationCode']}) departing at {flight['departureTime']}."
                )
            return

        if msg_type == "confirm_booking_ui":
            self.state.ui_confirmed = True
            note_user_input(self.state)
            self.start_turn(UI_CONFIRM_TEXT)
            return

        if msg_type == "reset_draft":
            self.interrupt()
            fresh = create_session_booking_state()
            self.state.draft = fresh.draft
            self.state.last_search_results = []
            self.state.confirmation_prepared = False
            self.state.confirmation_summary = None
            self.state.ui_confirmed = False
            self.state.readback_started = False
            self.state.user_replied_after_readback = False
            self.send(
                {
                    "type": "draft_reset",
                    "draft": self.state.draft,
                    "missingFields": get_missing_required_fields(self.state.draft),
                }
            )

    async def receive_loop(self) -> None:
        while not self.closed.is_set():
            raw = await self.ws.receive_text()
            try:
                parsed = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if isinstance(parsed, dict):
                await self.handle_client_message(parsed)

    async def close(self) -> None:
        self.closed.set()
        self.asr.close()
        if self.end_of_turn:
            self.end_of_turn.cancel()
        if self.turn is not None and not self.turn.done():
            if self.turn_cancel:
                self.turn_cancel.set()
            self.turn.cancel()
            with contextlib.suppress(BaseException):
                await self.turn


def _pick_voice(requested: str | None) -> str:
    # The UI still offers its earlier voice names; only Magpie voice names are passed through.
    if requested and requested.startswith("Magpie-"):
        return requested
    return DEFAULT_TTS_VOICE


async def handle_live_voice_websocket(websocket: WebSocket) -> None:
    await websocket.accept()

    if not get_nvidia_api_key():
        await websocket.send_json(
            {
                "type": "error",
                "message": "NVIDIA_API_KEY is not configured. Create a free key at "
                "https://build.nvidia.com and add it to your .env file.",
            }
        )
        await websocket.close()
        return

    session = VoiceSession(websocket, _pick_voice(websocket.query_params.get("voice")))
    sender = asyncio.create_task(session.sender())
    session.asr.start()
    session.send(
        {
            "type": "session_ready",
            "voiceName": session.voice_name,
            "outputSampleRate": TTS_SAMPLE_RATE,
            "draft": session.state.draft,
            "missingFields": get_missing_required_fields(session.state.draft),
            "bookings": get_all_bookings(),
        }
    )

    try:
        receiver = asyncio.create_task(session.receive_loop())
        closed = asyncio.create_task(session.closed.wait())
        await asyncio.wait({receiver, closed}, return_when=asyncio.FIRST_COMPLETED)
        for task in (receiver, closed):
            task.cancel()
        with contextlib.suppress(BaseException):
            await receiver
    except WebSocketDisconnect:
        pass
    finally:
        await session.close()
        session.send({"type": "session_closed"})
        session.outbox.put_nowait(None)
        with contextlib.suppress(BaseException):
            await asyncio.wait_for(sender, timeout=2)
        with contextlib.suppress(Exception):
            await websocket.close()
