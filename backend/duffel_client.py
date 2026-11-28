"""Minimal Duffel API client for live flight offers.

Enabled when DUFFEL_ACCESS_TOKEN is set. Use a test token (duffel_test_...) while
building: test mode returns sandbox offers (e.g. "Duffel Airways") and charges nothing.
Docs: https://duffel.com/docs/api
"""

from __future__ import annotations

import gzip
import json
import os
import re
import urllib.error
import urllib.request
from datetime import datetime
from typing import Any
from urllib.parse import urlencode

DUFFEL_API_BASE = "https://api.duffel.com"
DUFFEL_VERSION = "v2"

CABIN_TO_DUFFEL = {
    "Economy": "economy",
    "Premium Economy": "premium_economy",
    "Business": "business",
    "First": "first",
}

_place_cache: dict[str, dict[str, str] | None] = {}


class DuffelError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def is_enabled() -> bool:
    return bool(os.getenv("DUFFEL_ACCESS_TOKEN", "").strip())


def _decode(raw: bytes, encoding: str | None) -> Any:
    if encoding == "gzip":
        raw = gzip.decompress(raw)
    return json.loads(raw.decode("utf-8")) if raw else {}


def _request(
    method: str,
    path: str,
    *,
    body: dict[str, Any] | None = None,
    params: dict[str, Any] | None = None,
    timeout: float = 30,
) -> Any:
    token = os.getenv("DUFFEL_ACCESS_TOKEN", "").strip()
    if not token:
        raise DuffelError(0, "not_configured", "DUFFEL_ACCESS_TOKEN is not set.")

    url = DUFFEL_API_BASE + path + (f"?{urlencode(params)}" if params else "")
    data = json.dumps({"data": body}).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Duffel-Version": DUFFEL_VERSION,
            "Accept": "application/json",
            "Accept-Encoding": "gzip",
            "Content-Type": "application/json",
            "User-Agent": "flight-booking-agent",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = _decode(resp.read(), resp.headers.get("Content-Encoding"))
    except urllib.error.HTTPError as exc:
        try:
            payload = _decode(exc.read(), exc.headers.get("Content-Encoding"))
            first = (payload.get("errors") or [{}])[0]
            code = first.get("code") or "http_error"
            message = first.get("message") or first.get("title") or str(exc)
        except Exception:  # noqa: BLE001 - error body may be anything
            code, message = "http_error", str(exc)
        raise DuffelError(exc.code, code, message) from exc
    except urllib.error.URLError as exc:
        raise DuffelError(0, "network_error", f"Could not reach Duffel: {exc.reason}") from exc
    except TimeoutError as exc:
        raise DuffelError(0, "timeout", "Duffel did not respond in time.") from exc

    return payload.get("data")


def lookup_place(query: str) -> dict[str, str] | None:
    """Resolve a spoken city/airport name to an IATA code using Duffel places."""
    key = " ".join(query.strip().lower().split())
    if not key:
        return None
    if key in _place_cache:
        return _place_cache[key]

    result: dict[str, str] | None = None
    items = _request("GET", "/places/suggestions", params={"query": key}, timeout=10) or []
    for item in items:
        code = item.get("iata_code")
        if not code:
            continue
        if item.get("type") == "city":
            city = item.get("name") or code
        else:
            city = item.get("city_name") or (item.get("city") or {}).get("name") or item.get("name") or code
        result = {"code": code.upper(), "city": city, "terminal": "TBA"}
        break

    _place_cache[key] = result
    return result


def _format_duration(iso: str | None) -> str:
    if not iso:
        return ""
    m = re.fullmatch(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?.*", iso)
    if not m:
        return iso
    days, hours, mins = (int(g) if g else 0 for g in m.groups())
    return f"{days * 24 + hours}h {mins:02d}m"


def _clock(ts: str | None) -> str:
    return ts[11:16] if ts and len(ts) >= 16 else ""


def _day_offset(start: str | None, end: str | None) -> str:
    try:
        delta = (datetime.fromisoformat(end[:10]) - datetime.fromisoformat(start[:10])).days
    except (TypeError, ValueError):
        return ""
    return f"+{delta}" if delta > 0 else ""


def _slice_summary(sl: dict[str, Any], owner: dict[str, Any]) -> dict[str, Any]:
    segs = sl.get("segments") or []
    first, last = (segs[0], segs[-1]) if segs else ({}, {})
    carrier = first.get("marketing_carrier") or owner or {}
    number = first.get("marketing_carrier_flight_number") or ""
    origin = sl.get("origin") or {}
    dest = sl.get("destination") or {}
    return {
        "flightNumber": f"{carrier.get('iata_code', '')} {number}".strip(),
        "airline": carrier.get("name") or owner.get("name") or "",
        "originCode": origin.get("iata_code", ""),
        "originCity": origin.get("city_name") or origin.get("name") or origin.get("iata_code", ""),
        "destinationCode": dest.get("iata_code", ""),
        "destinationCity": dest.get("city_name") or dest.get("name") or dest.get("iata_code", ""),
        "departureDate": (first.get("departing_at") or "")[:10],
        "departureTime": _clock(first.get("departing_at")),
        "arrivalTime": _clock(last.get("arriving_at"))
        + _day_offset(first.get("departing_at"), last.get("arriving_at")),
        "duration": _format_duration(sl.get("duration")),
        "stops": max(0, len(segs) - 1),
        "connections": [s.get("destination", {}).get("iata_code", "") for s in segs[:-1]],
        "aircraft": (first.get("aircraft") or {}).get("name") or "",
        "terminal": first.get("origin_terminal") or "TBA",
    }


def _included_checked_bags(offer: dict[str, Any]) -> int | None:
    try:
        seg = offer["slices"][0]["segments"][0]
        bags = seg["passengers"][0].get("baggages") or []
    except (KeyError, IndexError, TypeError):
        return None
    return sum(int(b.get("quantity") or 0) for b in bags if b.get("type") == "checked")


def offer_to_flight(
    offer: dict[str, Any], cabin: str, passengers: int, search_params: dict[str, Any]
) -> dict[str, Any]:
    """Map a Duffel offer into the FlightOption shape the agent and UI already use."""
    owner = offer.get("owner") or {}
    slices = offer.get("slices") or []
    outbound = _slice_summary(slices[0], owner) if slices else {}
    total = float(offer.get("total_amount") or 0)
    per_passenger = round(total / max(1, passengers), 2)

    flight: dict[str, Any] = {
        "id": offer["id"],
        **{k: v for k, v in outbound.items() if k != "departureDate"},
        "gate": "TBA",
        "fares": {cabin: per_passenger},
        "seatsRemaining": None,
        # Live-offer extras
        "source": "duffel",
        "offerId": offer["id"],
        "currency": offer.get("total_currency") or "USD",
        "totalAmount": total,
        "baseAmount": float(offer.get("base_amount") or 0),
        "taxAmount": float(offer.get("tax_amount") or 0),
        "expiresAt": offer.get("expires_at"),
        "includedCheckedBags": _included_checked_bags(offer),
        "searchParams": search_params,
    }
    if len(slices) > 1:
        ret = _slice_summary(slices[1], owner)
        flight["returnFlight"] = {
            k: ret[k]
            for k in ("flightNumber", "departureDate", "departureTime", "arrivalTime", "duration", "stops")
        }
    return flight


def search_offers(
    *,
    origin_code: str,
    destination_code: str,
    departure_date: str,
    return_date: str | None,
    passengers: int,
    cabin: str,
    nonstop_only: bool = False,
    limit: int = 5,
) -> list[dict[str, Any]]:
    slices = [
        {"origin": origin_code, "destination": destination_code, "departure_date": departure_date}
    ]
    if return_date:
        slices.append(
            {"origin": destination_code, "destination": origin_code, "departure_date": return_date}
        )

    body: dict[str, Any] = {
        "slices": slices,
        # All travelers are searched as adults; children/infants are not collected yet.
        "passengers": [{"type": "adult"} for _ in range(max(1, passengers))],
        "cabin_class": CABIN_TO_DUFFEL.get(cabin, "economy"),
    }
    if nonstop_only:
        body["max_connections"] = 0

    data = _request(
        "POST",
        "/air/offer_requests",
        body=body,
        params={"return_offers": "true", "supplier_timeout": 10000},
        timeout=40,
    ) or {}

    search_params = {
        "originCode": origin_code,
        "destinationCode": destination_code,
        "departureDate": departure_date,
        "returnDate": return_date,
        "passengers": passengers,
        "cabinClass": cabin,
    }
    offers = sorted(data.get("offers") or [], key=lambda o: float(o.get("total_amount") or 0))
    return [offer_to_flight(o, cabin, passengers, search_params) for o in offers[:limit]]


def refresh_offer(flight: dict[str, Any]) -> dict[str, Any]:
    """Re-fetch an offer for its latest price. Raises DuffelError if it expired."""
    params = flight.get("searchParams") or {}
    offer = _request("GET", f"/air/offers/{flight['offerId']}", timeout=20)
    return offer_to_flight(
        offer,
        params.get("cabinClass") or next(iter(flight.get("fares") or {"Economy": 0})),
        int(params.get("passengers") or 1),
        params,
    )
