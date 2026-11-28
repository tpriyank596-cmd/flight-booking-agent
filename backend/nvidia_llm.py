"""NVIDIA-hosted chat model (OpenAI-compatible API) driving the booking tools.

Free API keys come from https://build.nvidia.com (they start with "nvapi-").
"""

from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Awaitable, Callable
from typing import Any

from openai import AsyncOpenAI

from .booking_engine import build_booking_system_instruction, get_booking_tools

logger = logging.getLogger(__name__)

NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
# Fast mixture-of-experts model trained for tool calling; override with NVIDIA_LLM_MODEL.
DEFAULT_LLM_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"

VOICE_STYLE_RULES = """

VOICE OUTPUT RULES (your text is converted to speech):
- Plain spoken sentences only: no markdown, bullet points, headings, emojis, tables or code.
- Never read out IDs such as offer or flight IDs; say the airline and flight number instead.
- Spell out email addresses naturally ("j dot smith at gmail dot com") when reading them back.
- Before calling a tool that takes a moment (searching, confirming, booking), say one short line such as "Let me check that for you."
"""

RunTool = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]
OnText = Callable[[str], Awaitable[None]]
OnToolOutcome = Callable[[dict[str, Any]], Awaitable[None]]


def get_nvidia_api_key() -> str | None:
    key = os.getenv("NVIDIA_API_KEY", "").strip()
    return key or None


def create_llm_client() -> AsyncOpenAI:
    key = get_nvidia_api_key()
    if not key:
        raise RuntimeError(
            "NVIDIA_API_KEY is not configured. Create a free key at https://build.nvidia.com "
            "and add it to your .env file."
        )
    return AsyncOpenAI(base_url=NVIDIA_BASE_URL, api_key=key, timeout=60, max_retries=2)


def llm_model() -> str:
    return os.getenv("NVIDIA_LLM_MODEL", "").strip() or DEFAULT_LLM_MODEL


def _extra_body() -> dict[str, Any] | None:
    """Optional model-specific request fields, e.g. to turn reasoning off:
    NVIDIA_LLM_EXTRA_BODY={"chat_template_kwargs": {"enable_thinking": false}}"""
    raw = os.getenv("NVIDIA_LLM_EXTRA_BODY", "").strip()
    if not raw:
        return None
    try:
        value = json.loads(raw)
    except json.JSONDecodeError:
        logger.warning("Ignoring NVIDIA_LLM_EXTRA_BODY: not valid JSON")
        return None
    return value if isinstance(value, dict) else None


def initial_messages(today_iso: str, *, voice: bool) -> list[dict[str, Any]]:
    prompt = build_booking_system_instruction(today_iso)
    if voice:
        prompt += VOICE_STYLE_RULES
    return [{"role": "system", "content": prompt}]


class ThinkStripper:
    """Removes <think>...</think> reasoning from streamed text, even across chunks."""

    OPEN, CLOSE = "<think>", "</think>"

    def __init__(self) -> None:
        self._buffer = ""
        self._in_think = False

    def feed(self, text: str) -> str:
        self._buffer += text
        out: list[str] = []
        while self._buffer:
            if self._in_think:
                end = self._buffer.find(self.CLOSE)
                if end < 0:
                    # Keep only a possible partial closing tag.
                    self._buffer = self._buffer[-(len(self.CLOSE) - 1):]
                    break
                self._buffer = self._buffer[end + len(self.CLOSE):]
                self._in_think = False
                continue
            start = self._buffer.find(self.OPEN)
            if start >= 0:
                out.append(self._buffer[:start])
                self._buffer = self._buffer[start + len(self.OPEN):]
                self._in_think = True
                continue
            # Hold back a trailing fragment that could be the start of "<think>".
            hold = 0
            for n in range(1, len(self.OPEN)):
                if self._buffer.endswith(self.OPEN[:n]):
                    hold = n
            out.append(self._buffer[: len(self._buffer) - hold])
            self._buffer = self._buffer[len(self._buffer) - hold:]
            break
        return "".join(out)

    def flush(self) -> str:
        rest = "" if self._in_think else self._buffer
        self._buffer = ""
        return rest


async def run_agent_turn(
    client: AsyncOpenAI,
    messages: list[dict[str, Any]],
    run_tool: RunTool,
    *,
    on_text: OnText | None = None,
    on_tool_outcome: OnToolOutcome | None = None,
    max_steps: int = 6,
) -> str:
    """Stream one assistant turn, executing tool calls until the model replies in text.

    `messages` is extended in place with the assistant and tool messages.
    Returns all assistant text produced during the turn.
    """
    spoken: list[str] = []
    extra = _extra_body()

    for _ in range(max_steps):
        stream = await client.chat.completions.create(
            model=llm_model(),
            messages=messages,
            tools=get_booking_tools(),
            tool_choice="auto",
            temperature=0.4,
            max_tokens=1024,
            stream=True,
            **({"extra_body": extra} if extra else {}),
        )

        stripper = ThinkStripper()
        text_parts: list[str] = []
        calls: dict[int, dict[str, str]] = {}

        async def emit(visible: str) -> None:
            if visible:
                text_parts.append(visible)
                if on_text:
                    await on_text(visible)

        async for chunk in stream:
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            if delta is None:
                continue
            if delta.content:
                await emit(stripper.feed(delta.content))
            for tc in delta.tool_calls or []:
                slot = calls.setdefault(tc.index or 0, {"id": "", "name": "", "arguments": ""})
                if tc.id:
                    slot["id"] = tc.id
                if tc.function is not None:
                    if tc.function.name:
                        slot["name"] = slot["name"] or tc.function.name
                    if tc.function.arguments:
                        slot["arguments"] += tc.function.arguments
        await emit(stripper.flush())

        text = "".join(text_parts).strip()
        if text:
            spoken.append(text)

        assistant: dict[str, Any] = {"role": "assistant", "content": text}
        tool_calls = [
            {
                "id": slot["id"] or f"call_{index}",
                "type": "function",
                "function": {"name": slot["name"], "arguments": slot["arguments"] or "{}"},
            }
            for index, slot in sorted(calls.items())
            if slot["name"]
        ]
        if tool_calls:
            assistant["tool_calls"] = tool_calls
        messages.append(assistant)

        if not tool_calls:
            return " ".join(spoken)

        for call in tool_calls:
            name = call["function"]["name"]
            try:
                args = json.loads(call["function"]["arguments"] or "{}")
            except json.JSONDecodeError:
                args = None
            if not isinstance(args, dict):
                content = json.dumps(
                    {"ok": False, "error": "Tool arguments were not a valid JSON object. Try again."}
                )
            else:
                outcome = await run_tool(name, args)
                if on_tool_outcome:
                    await on_tool_outcome(outcome)
                content = json.dumps(outcome["response"], default=str)
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": content})

    logger.warning("Agent turn hit the %d-step tool limit", max_steps)
    return " ".join(spoken)
