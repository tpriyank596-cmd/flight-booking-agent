from __future__ import annotations

import secrets
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from google.genai import types

from .flight_catalog import (
    find_flight_by_id_or_number,
    resolve_airport,
    search_flight_inventory,
)


@dataclass
class SessionBookingState:
    draft: dict[str, Any] = field(
        default_factory=lambda: {
            "checkedBags": 1,
        }
    )
    last_search_results: list[dict[str, Any]] = field(default_factory=list)
    confirmation_prepared: bool = False
    confirmation_summary: dict[str, Any] | None = None
    ui_confirmed: bool = False
    tool_history: list[dict[str, Any]] = field(default_factory=list)


# In-memory confirmed bookings registry for the running Python server
_confirmed_bookings_store: list[dict[str, Any]] = []


def get_all_bookings() -> list[dict[str, Any]]:
    return list(_confirmed_bookings_store)


def cancel_booking_by_pnr(pnr: str) -> dict[str, Any] | None:
    target_pnr = pnr.strip().upper()
    for booking in _confirmed_bookings_store:
        if booking["pnr"].upper() == target_pnr:
            booking["status"] = "Cancelled"
            return booking
    return None


def create_session_booking_state() -> SessionBookingState:
    return SessionBookingState()


def _normalize_cabin_class(raw: Any) -> str | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    lower = raw.strip().lower()
    if "first" in lower:
        return "First"
    if "business" in lower:
        return "Business"
    if "premium" in lower:
        return "Premium Economy"
    if "econ" in lower or "coach" in lower:
        return "Economy"
    return None


def _normalize_trip_type(raw: Any) -> str | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    lower = raw.strip().lower()
    if "round" in lower or "return" in lower:
        return "round-trip"
    if "one" in lower:
        return "one-way"
    return None


def _normalize_seat_preference(raw: Any) -> str | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    lower = raw.strip().lower()
    if "window" in lower:
        return "Window"
    if "aisle" in lower:
        return "Aisle"
    if "middle" in lower:
        return "Middle"
    if "no" in lower or "any" in lower:
        return "No preference"
    return None


def get_missing_required_fields(draft: dict[str, Any]) -> list[str]:
    missing: list[str] = []
    if not draft.get("origin"):
        missing.append("departure city or airport")
    if not draft.get("destination"):
        missing.append("destination city or airport")
    if not draft.get("tripType"):
        missing.append("trip type (one-way or round-trip)")
    if not draft.get("departureDate"):
        missing.append("departure date")
    if draft.get("tripType") == "round-trip" and not draft.get("returnDate"):
        missing.append("return date")
    passengers = draft.get("passengers")
    if not isinstance(passengers, int) or passengers < 1:
        missing.append("number of passengers")
    if not draft.get("cabinClass"):
        missing.append("cabin class")
    if not draft.get("selectedFlightId") or not draft.get("selectedFlight"):
        missing.append("selected flight from search results")
    name = draft.get("passengerName")
    if not isinstance(name, str) or len(name.strip()) < 2:
        missing.append("passenger full name")
    email = draft.get("passengerEmail")
    if not isinstance(email, str) or "@" not in email:
        missing.append("passenger email address")
    return missing


def _compute_boarding_time(departure_time: str) -> str:
    parts = departure_time.split(":")
    hh = int(parts[0]) if len(parts) > 0 and parts[0].isdigit() else 9
    mm = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0
    total = (hh * 60 + mm - 40 + 24 * 60) % (24 * 60)
    return f"{total // 60:02d}:{total % 60:02d}"


def _assign_seats(cabin: str, count: int, preference: str) -> list[str]:
    start_row = (
        1
        if cabin == "First"
        else 4
        if cabin == "Business"
        else 11
        if cabin == "Premium Economy"
        else 18
    )
    preferred_col = (
        "A"
        if preference == "Window"
        else "C"
        if preference == "Aisle"
        else "B"
        if preference == "Middle"
        else "A"
    )
    cols = (
        ["A", "D", "F", "K"]
        if cabin in ("First", "Business")
        else ["A", "B", "C", "D", "E", "F"]
    )
    start_idx = cols.index(preferred_col) if preferred_col in cols else 0

    seats: list[str] = []
    for i in range(count):
        row = start_row + (start_idx + i) // len(cols)
        col = cols[(start_idx + i) % len(cols)]
        seats.append(f"{row}{col}")
    return seats


def _generate_pnr() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(6))


def _generate_eticket_number() -> str:
    num = secrets.randbelow(8999999999) + 1000000000
    return f"014-{num}"


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def build_booking_system_instruction(today_iso: str) -> str:
    return f"""You are Sarah, the Voice Flight Booking Concierge for Meridian Air. Today's date is {today_iso}.

Your job is to help travelers book flights through a calm, polished, natural voice conversation while gathering EVERY required piece of information, confirming all details clearly with the traveler, and then executing the booking tool call.

REQUIRED INFORMATION TO COLLECT BEFORE CONFIRMING:
1. Departure city or airport (origin)
2. Destination city or airport (destination)
3. Trip type (one-way or round-trip)
4. Departure date (YYYY-MM-DD; infer year relative to {today_iso} and confirm if ambiguous) — plus return date if round-trip
5. Number of passengers
6. Cabin class (Economy, Premium Economy, Business, or First)
7. Specific flight selected from search_flights results
8. Primary passenger's full legal name
9. Contact email address for e-ticket delivery (also ask if they have a Window/Aisle seat preference or checked bags)

STRICT 4-STAGE WORKFLOW:
- Stage 1 (Gather & Track): Greet the traveler warmly and ask how you can help with their flight. Ask only 1 to 2 natural questions per turn. Every time the traveler provides new trip or passenger details, call `update_booking_draft` so their live booking dossier updates immediately.
- Stage 2 (Search & Choose): As soon as you know origin and destination (and ideally trip type, date, and cabin class), call `search_flights`. Briefly present the top 2 to 3 matching options (flight number, departure/arrival time, nonstop vs stops, and price) and ask which flight they want to select. When they pick one, call `update_booking_draft` with `selectedFlightId`.
- Stage 3 (Traveler Details): Collect the passenger's full legal name, email address, and optional seat preference (Window or Aisle) and checked bags. Call `update_booking_draft` as you collect them.
- Stage 4 (Mandatory Readback & Explicit Confirmation before Booking):
  * Once ALL required fields are collected, call `prepare_booking_confirmation`.
  * Read back the complete booking summary clearly aloud: airline & flight number, route (origin to destination), departure date (and return date if round-trip), number of passengers, cabin class, passenger full name, email address, seat preference, and the exact total price including taxes and fees.
  * Explicitly ask: "Please confirm if all of these details are correct and if you would like me to book this flight now."
  * NEVER call `book_flight` until AFTER `prepare_booking_confirmation` succeeds AND the traveler explicitly confirms (e.g., "yes", "confirm", "go ahead and book it").
  * If the traveler asks to change any detail during confirmation, update it via `update_booking_draft`, call `prepare_booking_confirmation` again, and re-confirm before booking.
  * Once confirmed, call `book_flight` with `userConfirmed: true`, then congratulate them and read out their 6-character PNR booking reference, e-ticket number, assigned seat(s), and departure gate.

CONVERSATION STYLE:
- Warm, composed, concise airline concierge tone. Keep turns brief (2–3 spoken sentences) unless reading back the final confirmation summary.
- Never invent flight numbers or prices — always use the results returned by `search_flights` and `prepare_booking_confirmation`.
- Speak dates and prices naturally (e.g., "December twelfth" and "six hundred forty-two dollars")."""


def get_booking_tool_declarations(non_blocking: bool) -> list[types.FunctionDeclaration]:
    behavior_kwargs: dict[str, Any] = (
        {"behavior": types.Behavior.NON_BLOCKING} if non_blocking else {}
    )

    return [
        types.FunctionDeclaration(
            name="update_booking_draft",
            description=(
                "Updates the traveler booking dossier with any newly collected trip or "
                "passenger details. Call this incrementally whenever the traveler shares "
                "route, dates, passengers, cabin class, chosen flight, name, email, "
                "seat preference, or bags."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "origin": types.Schema(
                        type=types.Type.STRING,
                        description="Departure city or 3-letter IATA airport code (e.g., New York or JFK).",
                    ),
                    "destination": types.Schema(
                        type=types.Type.STRING,
                        description="Destination city or 3-letter IATA airport code (e.g., London or LHR).",
                    ),
                    "tripType": types.Schema(
                        type=types.Type.STRING,
                        description='Either "one-way" or "round-trip".',
                    ),
                    "departureDate": types.Schema(
                        type=types.Type.STRING,
                        description="Departure date in YYYY-MM-DD format.",
                    ),
                    "returnDate": types.Schema(
                        type=types.Type.STRING,
                        description="Return date in YYYY-MM-DD format (only for round-trip).",
                    ),
                    "passengers": types.Schema(
                        type=types.Type.INTEGER,
                        description="Number of passengers traveling (1 to 9).",
                    ),
                    "cabinClass": types.Schema(
                        type=types.Type.STRING,
                        description="Cabin class: Economy, Premium Economy, Business, or First.",
                    ),
                    "selectedFlightId": types.Schema(
                        type=types.Type.STRING,
                        description="Flight ID or flight number selected by the traveler from search_flights.",
                    ),
                    "passengerName": types.Schema(
                        type=types.Type.STRING,
                        description="Primary passenger full legal name.",
                    ),
                    "passengerEmail": types.Schema(
                        type=types.Type.STRING,
                        description="Email address for booking confirmation and e-ticket.",
                    ),
                    "passengerPhone": types.Schema(
                        type=types.Type.STRING,
                        description="Optional phone number for flight notifications.",
                    ),
                    "seatPreference": types.Schema(
                        type=types.Type.STRING,
                        description="Seat preference: Window, Aisle, Middle, or No preference.",
                    ),
                    "checkedBags": types.Schema(
                        type=types.Type.INTEGER,
                        description="Number of checked bags (0 to 4).",
                    ),
                    "specialRequests": types.Schema(
                        type=types.Type.STRING,
                        description="Optional meal or accessibility requests.",
                    ),
                },
            ),
            **behavior_kwargs,
        ),
        types.FunctionDeclaration(
            name="search_flights",
            description=(
                "Searches available Meridian Air flights for a given origin and destination. "
                "Returns flight IDs, flight numbers, times, stops, aircraft, and fares by cabin class."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "origin": types.Schema(
                        type=types.Type.STRING,
                        description="Departure city or IATA code (e.g., JFK, San Francisco).",
                    ),
                    "destination": types.Schema(
                        type=types.Type.STRING,
                        description="Destination city or IATA code (e.g., LHR, Tokyo).",
                    ),
                    "departureDate": types.Schema(
                        type=types.Type.STRING,
                        description="Departure date in YYYY-MM-DD format.",
                    ),
                    "cabinClass": types.Schema(
                        type=types.Type.STRING,
                        description="Preferred cabin class (Economy, Premium Economy, Business, First).",
                    ),
                    "nonstopOnly": types.Schema(
                        type=types.Type.BOOLEAN,
                        description="Set true if the traveler only wants nonstop flights.",
                    ),
                },
                required=["origin", "destination"],
            ),
            **behavior_kwargs,
        ),
        types.FunctionDeclaration(
            name="prepare_booking_confirmation",
            description=(
                "Validates that all required booking information has been collected, locks in "
                "the exact itemized total fare (base fare, baggage, taxes), and displays the "
                "confirmation summary so the agent can read back every detail and ask the "
                "traveler for explicit confirmation before booking."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "selectedFlightId": types.Schema(
                        type=types.Type.STRING,
                        description="Selected flight ID or flight number.",
                    ),
                    "departureDate": types.Schema(
                        type=types.Type.STRING,
                        description="Departure date (YYYY-MM-DD).",
                    ),
                    "returnDate": types.Schema(
                        type=types.Type.STRING,
                        description="Return date (YYYY-MM-DD) if round-trip.",
                    ),
                    "tripType": types.Schema(
                        type=types.Type.STRING,
                        description='"one-way" or "round-trip".',
                    ),
                    "passengers": types.Schema(
                        type=types.Type.INTEGER,
                        description="Total passengers.",
                    ),
                    "cabinClass": types.Schema(
                        type=types.Type.STRING,
                        description="Cabin class.",
                    ),
                    "passengerName": types.Schema(
                        type=types.Type.STRING,
                        description="Primary passenger full legal name.",
                    ),
                    "passengerEmail": types.Schema(
                        type=types.Type.STRING,
                        description="Contact email address.",
                    ),
                    "seatPreference": types.Schema(
                        type=types.Type.STRING,
                        description="Window, Aisle, Middle, or No preference.",
                    ),
                    "checkedBags": types.Schema(
                        type=types.Type.INTEGER,
                        description="Number of checked bags.",
                    ),
                },
            ),
            **behavior_kwargs,
        ),
        types.FunctionDeclaration(
            name="book_flight",
            description=(
                "Executes the final flight reservation and issues a confirmed PNR and e-ticket. "
                "MUST ONLY be called AFTER prepare_booking_confirmation has succeeded AND the "
                "traveler has explicitly confirmed all itinerary details and total price."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "userConfirmed": types.Schema(
                        type=types.Type.BOOLEAN,
                        description=(
                            "Must be true, verifying that the traveler explicitly confirmed "
                            "the full readback summary."
                        ),
                    ),
                    "selectedFlightId": types.Schema(
                        type=types.Type.STRING,
                        description="Selected flight ID or flight number.",
                    ),
                    "passengerName": types.Schema(
                        type=types.Type.STRING,
                        description="Confirmed passenger full name.",
                    ),
                    "passengerEmail": types.Schema(
                        type=types.Type.STRING,
                        description="Confirmed passenger email address.",
                    ),
                },
                required=["userConfirmed"],
            ),
            **behavior_kwargs,
        ),
    ]


def _apply_draft_updates(state: SessionBookingState, args: dict[str, Any]) -> None:
    d = state.draft

    origin = args.get("origin")
    if isinstance(origin, str) and origin.strip():
        resolved = resolve_airport(origin)
        d["origin"] = resolved["city"]
        d["originCode"] = resolved["code"]

    destination = args.get("destination")
    if isinstance(destination, str) and destination.strip():
        resolved = resolve_airport(destination)
        d["destination"] = resolved["city"]
        d["destinationCode"] = resolved["code"]

    trip_type = _normalize_trip_type(args.get("tripType"))
    if trip_type:
        d["tripType"] = trip_type

    dep_date = args.get("departureDate")
    if isinstance(dep_date, str) and dep_date.strip():
        d["departureDate"] = dep_date.strip()

    ret_date = args.get("returnDate")
    if isinstance(ret_date, str) and ret_date.strip():
        d["returnDate"] = ret_date.strip()

    passengers = args.get("passengers")
    if isinstance(passengers, (int, float)) and not isinstance(passengers, bool):
        d["passengers"] = max(1, min(9, int(round(passengers))))

    cabin = _normalize_cabin_class(args.get("cabinClass"))
    if cabin:
        d["cabinClass"] = cabin

    flight_ref = args.get("selectedFlightId")
    if isinstance(flight_ref, str) and flight_ref.strip():
        cleaned_ref = flight_ref.strip().lower()
        compact_ref = "".join(cleaned_ref.split())
        match = next(
            (
                f
                for f in state.last_search_results
                if f["id"].lower() == cleaned_ref
                or "".join(f["flightNumber"].lower().split()) == compact_ref
            ),
            None,
        ) or find_flight_by_id_or_number(flight_ref)

        if match:
            d["selectedFlightId"] = match["id"]
            d["selectedFlight"] = match
            d["origin"] = match["originCity"]
            d["originCode"] = match["originCode"]
            d["destination"] = match["destinationCity"]
            d["destinationCode"] = match["destinationCode"]

    name = args.get("passengerName")
    if isinstance(name, str) and name.strip():
        d["passengerName"] = name.strip()

    email = args.get("passengerEmail")
    if isinstance(email, str) and email.strip():
        d["passengerEmail"] = email.strip().lower()

    phone = args.get("passengerPhone")
    if isinstance(phone, str) and phone.strip():
        d["passengerPhone"] = phone.strip()

    seat_pref = _normalize_seat_preference(args.get("seatPreference"))
    if seat_pref:
        d["seatPreference"] = seat_pref

    checked_bags = args.get("checkedBags")
    if isinstance(checked_bags, (int, float)) and not isinstance(checked_bags, bool):
        d["checkedBags"] = max(0, min(4, int(round(checked_bags))))

    special = args.get("specialRequests")
    if isinstance(special, str) and special.strip():
        d["specialRequests"] = special.strip()


def execute_booking_tool(
    state: SessionBookingState,
    tool_name: str,
    raw_args: dict[str, Any] | None = None,
) -> dict[str, Any]:
    args = raw_args or {}
    started_at = time.perf_counter()
    tool_id = f"tool_{int(time.time() * 1000)}_{secrets.token_hex(3)}"
    timestamp = _iso_now()

    def elapsed_ms() -> int:
        return max(1, int((time.perf_counter() - started_at) * 1000))

    if tool_name == "update_booking_draft":
        _apply_draft_updates(state, args)
        state.confirmation_prepared = False
        state.confirmation_summary = None
        state.ui_confirmed = False

        missing = get_missing_required_fields(state.draft)
        selected = state.draft.get("selectedFlight")
        draft_summary = {
            **state.draft,
            "selectedFlight": (
                {
                    "id": selected["id"],
                    "flightNumber": selected["flightNumber"],
                    "departureTime": selected["departureTime"],
                    "arrivalTime": selected["arrivalTime"],
                }
                if selected
                else None
            ),
        }
        response = {
            "ok": True,
            "draft": draft_summary,
            "missingRequiredFields": missing,
            "readyForConfirmation": len(missing) == 0,
        }
        updated_keys = [k for k, v in args.items() if v is not None]
        activity = {
            "id": tool_id,
            "toolName": "update_booking_draft",
            "timestamp": timestamp,
            "durationMs": elapsed_ms(),
            "status": "success",
            "args": args,
            "result": response,
            "summary": (
                f"Updated dossier fields: {', '.join(updated_keys)}"
                if updated_keys
                else "Reviewed booking dossier"
            ),
        }
        state.tool_history.append(activity)
        return {"response": response, "activity": activity, "eventType": "draft_updated"}

    if tool_name == "search_flights":
        origin_arg = str(args.get("origin") or state.draft.get("origin") or "").strip()
        dest_arg = str(
            args.get("destination") or state.draft.get("destination") or ""
        ).strip()

        if not origin_arg or not dest_arg:
            response = {
                "ok": False,
                "error": "Both origin and destination are required to search flights.",
            }
            activity = {
                "id": tool_id,
                "toolName": "search_flights",
                "timestamp": timestamp,
                "durationMs": elapsed_ms(),
                "status": "error",
                "args": args,
                "result": response,
                "summary": "Flight search missing origin or destination",
            }
            state.tool_history.append(activity)
            return {"response": response, "activity": activity, "eventType": "tool_notice"}

        cabin = (
            _normalize_cabin_class(args.get("cabinClass"))
            or state.draft.get("cabinClass")
            or "Economy"
        )

        _apply_draft_updates(
            state,
            {
                "origin": origin_arg,
                "destination": dest_arg,
                "departureDate": args.get("departureDate"),
                "cabinClass": args.get("cabinClass"),
            },
        )

        flights = search_flight_inventory(
            origin=origin_arg,
            destination=dest_arg,
            cabin_class=cabin,
            nonstop_only=bool(args.get("nonstopOnly", False)),
        )
        state.last_search_results = flights

        first_orig = flights[0]["originCode"] if flights else origin_arg
        first_dest = flights[0]["destinationCode"] if flights else dest_arg

        response = {
            "ok": True,
            "route": f"{first_orig} -> {first_dest}",
            "cabinClassShown": cabin,
            "flightCount": len(flights),
            "flights": [
                {
                    "id": f["id"],
                    "flightNumber": f["flightNumber"],
                    "airline": f["airline"],
                    "origin": f"{f['originCity']} ({f['originCode']})",
                    "destination": f"{f['destinationCity']} ({f['destinationCode']})",
                    "departureTime": f["departureTime"],
                    "arrivalTime": f["arrivalTime"],
                    "duration": f["duration"],
                    "stops": "Nonstop" if f["stops"] == 0 else f"{f['stops']} stop",
                    "aircraft": f["aircraft"],
                    "fareForSelectedCabinUsd": f["fares"][cabin],
                    "allFaresUsd": f["fares"],
                    "seatsRemaining": f["seatsRemaining"],
                }
                for f in flights
            ],
        }
        activity = {
            "id": tool_id,
            "toolName": "search_flights",
            "timestamp": timestamp,
            "durationMs": elapsed_ms(),
            "status": "success",
            "args": args,
            "result": response,
            "summary": f"Found {len(flights)} flights for {first_orig} → {first_dest}",
        }
        state.tool_history.append(activity)
        return {
            "response": response,
            "activity": activity,
            "eventType": "flights_found",
            "flights": flights,
        }

    if tool_name == "prepare_booking_confirmation":
        _apply_draft_updates(state, args)
        missing = get_missing_required_fields(state.draft)
        flight = state.draft.get("selectedFlight")

        if missing or not flight:
            response = {
                "ok": False,
                "status": "missing_information",
                "missingFields": missing,
                "message": (
                    f"Cannot prepare confirmation yet. Still missing: {', '.join(missing)}. "
                    "Ask the traveler for these details first."
                ),
            }
            activity = {
                "id": tool_id,
                "toolName": "prepare_booking_confirmation",
                "timestamp": timestamp,
                "durationMs": elapsed_ms(),
                "status": "blocked",
                "args": args,
                "result": response,
                "summary": f"Confirmation blocked — missing {len(missing)} required field(s)",
            }
            state.tool_history.append(activity)
            return {"response": response, "activity": activity, "eventType": "tool_notice"}

        d = state.draft
        cabin = d.get("cabinClass") or "Economy"
        passengers = int(d.get("passengers") or 1)
        trip_type = d.get("tripType") or "one-way"
        checked_bags = int(d.get("checkedBags") if d.get("checkedBags") is not None else 1)
        seat_preference = d.get("seatPreference") or "No preference"

        one_way_base = flight["fares"][cabin]
        base_fare_per_passenger = (
            round(one_way_base * 1.85) if trip_type == "round-trip" else one_way_base
        )
        free_bags = 1 if cabin == "Economy" else 2
        extra_bags = max(0, checked_bags - free_bags)
        baggage_fee = extra_bags * 45 * passengers
        subtotal = base_fare_per_passenger * passengers + baggage_fee
        taxes_and_fees = round(subtotal * 0.115)
        total_price = subtotal + taxes_and_fees

        summary: dict[str, Any] = {
            "flight": flight,
            "tripType": trip_type,
            "departureDate": d["departureDate"],
            "returnDate": d.get("returnDate") if trip_type == "round-trip" else None,
            "passengers": passengers,
            "cabinClass": cabin,
            "passengerName": d["passengerName"],
            "passengerEmail": d["passengerEmail"],
            "passengerPhone": d.get("passengerPhone"),
            "seatPreference": seat_preference,
            "checkedBags": checked_bags,
            "specialRequests": d.get("specialRequests"),
            "baseFarePerPassenger": base_fare_per_passenger,
            "baggageFee": baggage_fee,
            "taxesAndFees": taxes_and_fees,
            "totalPrice": total_price,
            "currency": "USD",
            "preparedAt": timestamp,
        }

        state.confirmation_prepared = True
        state.confirmation_summary = summary

        response = {
            "ok": True,
            "status": "awaiting_user_confirmation",
            "summary": {
                "flightNumber": flight["flightNumber"],
                "airline": flight["airline"],
                "route": (
                    f"{flight['originCity']} ({flight['originCode']}) to "
                    f"{flight['destinationCity']} ({flight['destinationCode']})"
                ),
                "departureTime": flight["departureTime"],
                "arrivalTime": flight["arrivalTime"],
                "tripType": trip_type,
                "departureDate": summary["departureDate"],
                "returnDate": summary["returnDate"],
                "passengers": passengers,
                "cabinClass": cabin,
                "passengerName": summary["passengerName"],
                "passengerEmail": summary["passengerEmail"],
                "seatPreference": seat_preference,
                "checkedBags": checked_bags,
                "totalPriceUsd": total_price,
                "taxesAndFeesUsd": taxes_and_fees,
            },
            "instruction": (
                "Read back EVERY itinerary detail and the total price clearly to the traveler, "
                "and ask for their explicit verbal confirmation before calling book_flight."
            ),
        }

        activity = {
            "id": tool_id,
            "toolName": "prepare_booking_confirmation",
            "timestamp": timestamp,
            "durationMs": elapsed_ms(),
            "status": "success",
            "args": args,
            "result": response,
            "summary": (
                f"Locked quote ${total_price:,} USD for {flight['flightNumber']} — "
                "awaiting user confirmation"
            ),
        }
        state.tool_history.append(activity)
        return {
            "response": response,
            "activity": activity,
            "eventType": "confirmation_ready",
            "confirmationSummary": summary,
        }

    if tool_name == "book_flight":
        _apply_draft_updates(state, args)
        user_confirmed = bool(args.get("userConfirmed")) or state.ui_confirmed

        if not state.confirmation_prepared or not state.confirmation_summary:
            response = {
                "ok": False,
                "status": "confirmation_required",
                "error": (
                    "Booking blocked: you MUST call prepare_booking_confirmation first, "
                    "read all itinerary details and total price to the traveler, and obtain "
                    "their explicit confirmation before calling book_flight."
                ),
            }
            activity = {
                "id": tool_id,
                "toolName": "book_flight",
                "timestamp": timestamp,
                "durationMs": elapsed_ms(),
                "status": "blocked",
                "args": args,
                "result": response,
                "summary": "Blocked book_flight — confirmation summary was not prepared first",
            }
            state.tool_history.append(activity)
            return {"response": response, "activity": activity, "eventType": "tool_notice"}

        if not user_confirmed:
            response = {
                "ok": False,
                "status": "confirmation_required",
                "error": (
                    "Booking blocked: userConfirmed must be true after the traveler "
                    "explicitly confirms the readback summary."
                ),
            }
            activity = {
                "id": tool_id,
                "toolName": "book_flight",
                "timestamp": timestamp,
                "durationMs": elapsed_ms(),
                "status": "blocked",
                "args": args,
                "result": response,
                "summary": "Blocked book_flight — explicit traveler confirmation required",
            }
            state.tool_history.append(activity)
            return {"response": response, "activity": activity, "eventType": "tool_notice"}

        s = state.confirmation_summary
        pnr = _generate_pnr()
        eticket = _generate_eticket_number()
        seats = _assign_seats(s["cabinClass"], s["passengers"], s["seatPreference"])
        boarding_group = (
            "Group 1"
            if s["cabinClass"] in ("First", "Business")
            else "Group 2"
            if s["cabinClass"] == "Premium Economy"
            else "Group 3"
        )
        boarding_time = _compute_boarding_time(s["flight"]["departureTime"])

        booking: dict[str, Any] = {
            "pnr": pnr,
            "eTicketNumber": eticket,
            "status": "Confirmed",
            "bookedAt": timestamp,
            "seatAssignments": seats,
            "boardingGroup": boarding_group,
            "boardingTime": boarding_time,
            "flight": s["flight"],
            "tripType": s["tripType"],
            "departureDate": s["departureDate"],
            "returnDate": s.get("returnDate"),
            "passengers": s["passengers"],
            "cabinClass": s["cabinClass"],
            "passengerName": s["passengerName"],
            "passengerEmail": s["passengerEmail"],
            "passengerPhone": s.get("passengerPhone"),
            "seatPreference": s["seatPreference"],
            "checkedBags": s["checkedBags"],
            "specialRequests": s.get("specialRequests"),
            "totalPrice": s["totalPrice"],
            "currency": s["currency"],
        }

        _confirmed_bookings_store.insert(0, booking)

        state.confirmation_prepared = False
        state.confirmation_summary = None
        state.ui_confirmed = False

        response = {
            "ok": True,
            "status": "booked",
            "pnr": booking["pnr"],
            "eTicketNumber": booking["eTicketNumber"],
            "flightNumber": booking["flight"]["flightNumber"],
            "route": f"{booking['flight']['originCode']} -> {booking['flight']['destinationCode']}",
            "departureDate": booking["departureDate"],
            "departureTime": booking["flight"]["departureTime"],
            "terminal": booking["flight"]["terminal"],
            "gate": booking["flight"]["gate"],
            "boardingGroup": booking["boardingGroup"],
            "boardingTime": booking["boardingTime"],
            "seatAssignments": booking["seatAssignments"],
            "passengerName": booking["passengerName"],
            "passengerEmail": booking["passengerEmail"],
            "totalChargedUsd": booking["totalPrice"],
        }

        activity = {
            "id": tool_id,
            "toolName": "book_flight",
            "timestamp": timestamp,
            "durationMs": elapsed_ms(),
            "status": "success",
            "args": args,
            "result": response,
            "summary": (
                f"Issued reservation PNR {booking['pnr']} "
                f"({booking['flight']['flightNumber']}, "
                f"{booking['flight']['originCode']}→{booking['flight']['destinationCode']})"
            ),
        }
        state.tool_history.append(activity)
        return {
            "response": response,
            "activity": activity,
            "eventType": "booking_confirmed",
            "confirmedBooking": booking,
        }

    fallback_response = {"ok": False, "error": f"Unknown tool: {tool_name}"}
    activity = {
        "id": tool_id,
        "toolName": tool_name or "update_booking_draft",
        "timestamp": timestamp,
        "durationMs": elapsed_ms(),
        "status": "error",
        "args": args,
        "result": fallback_response,
        "summary": f"Unknown tool call: {tool_name}",
    }
    state.tool_history.append(activity)
    return {"response": fallback_response, "activity": activity, "eventType": "tool_notice"}
