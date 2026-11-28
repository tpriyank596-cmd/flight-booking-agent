from __future__ import annotations

import re
from typing import Any

AIRPORTS: list[dict[str, Any]] = [
    {"code": "JFK", "city": "New York", "country": "USA", "aliases": ["new york", "nyc", "manhattan", "jfk", "john f kennedy", "ewr", "lga"], "hubTerminal": "Terminal 4"},
    {"code": "LAX", "city": "Los Angeles", "country": "USA", "aliases": ["los angeles", "la", "lax"], "hubTerminal": "Terminal B"},
    {"code": "SFO", "city": "San Francisco", "country": "USA", "aliases": ["san francisco", "sf", "bay area", "sfo"], "hubTerminal": "International Terminal"},
    {"code": "ORD", "city": "Chicago", "country": "USA", "aliases": ["chicago", "ohare", "o'hare", "ord"], "hubTerminal": "Terminal 1"},
    {"code": "MIA", "city": "Miami", "country": "USA", "aliases": ["miami", "mia"], "hubTerminal": "Concourse D"},
    {"code": "SEA", "city": "Seattle", "country": "USA", "aliases": ["seattle", "sea", "seatac"], "hubTerminal": "South Satellite"},
    {"code": "BOS", "city": "Boston", "country": "USA", "aliases": ["boston", "bos", "logan"], "hubTerminal": "Terminal E"},
    {"code": "ATL", "city": "Atlanta", "country": "USA", "aliases": ["atlanta", "atl"], "hubTerminal": "Concourse F"},
    {"code": "DFW", "city": "Dallas", "country": "USA", "aliases": ["dallas", "fort worth", "dfw"], "hubTerminal": "Terminal D"},
    {"code": "LHR", "city": "London", "country": "UK", "aliases": ["london", "heathrow", "lhr", "gatwick", "uk"], "hubTerminal": "Terminal 5"},
    {"code": "CDG", "city": "Paris", "country": "France", "aliases": ["paris", "charles de gaulle", "cdg", "orly"], "hubTerminal": "Terminal 2E"},
    {"code": "FRA", "city": "Frankfurt", "country": "Germany", "aliases": ["frankfurt", "fra"], "hubTerminal": "Terminal 1"},
    {"code": "AMS", "city": "Amsterdam", "country": "Netherlands", "aliases": ["amsterdam", "schiphol", "ams"], "hubTerminal": "Departure Hall 2"},
    {"code": "ZRH", "city": "Zurich", "country": "Switzerland", "aliases": ["zurich", "zrh"], "hubTerminal": "Airside Center"},
    {"code": "NRT", "city": "Tokyo", "country": "Japan", "aliases": ["tokyo", "narita", "haneda", "nrt", "hnd"], "hubTerminal": "Terminal 1"},
    {"code": "SIN", "city": "Singapore", "country": "Singapore", "aliases": ["singapore", "changi", "sin"], "hubTerminal": "Terminal 3"},
    {"code": "DXB", "city": "Dubai", "country": "UAE", "aliases": ["dubai", "dxb"], "hubTerminal": "Terminal 3"},
    {"code": "DEL", "city": "New Delhi", "country": "India", "aliases": ["delhi", "new delhi", "del"], "hubTerminal": "Terminal 3"},
    {"code": "BOM", "city": "Mumbai", "country": "India", "aliases": ["mumbai", "bombay", "bom"], "hubTerminal": "Terminal 2"},
    {"code": "BLR", "city": "Bengaluru", "country": "India", "aliases": ["bengaluru", "bangalore", "blr"], "hubTerminal": "Terminal 2"},
    {"code": "SYD", "city": "Sydney", "country": "Australia", "aliases": ["sydney", "syd"], "hubTerminal": "Terminal 1"},
    {"code": "YYZ", "city": "Toronto", "country": "Canada", "aliases": ["toronto", "pearson", "yyz"], "hubTerminal": "Terminal 1"},
]

FEATURED_FLIGHTS: list[dict[str, Any]] = [
    {
        "id": "MR-102-JFK-LHR",
        "flightNumber": "MR 102",
        "airline": "Meridian Air",
        "originCode": "JFK",
        "originCity": "New York",
        "destinationCode": "LHR",
        "destinationCity": "London",
        "departureTime": "19:15",
        "arrivalTime": "07:20",
        "duration": "7h 05m",
        "stops": 0,
        "aircraft": "Airbus A350-900",
        "terminal": "Terminal 4",
        "gate": "B22",
        "fares": {"Economy": 540, "Premium Economy": 980, "Business": 2650, "First": 4900},
        "seatsRemaining": 14,
    },
    {
        "id": "MR-108-JFK-LHR",
        "flightNumber": "MR 108",
        "airline": "Meridian Air",
        "originCode": "JFK",
        "originCity": "New York",
        "destinationCode": "LHR",
        "destinationCity": "London",
        "departureTime": "22:05",
        "arrivalTime": "10:15",
        "duration": "7h 10m",
        "stops": 0,
        "aircraft": "Boeing 787-9",
        "terminal": "Terminal 4",
        "gate": "B18",
        "fares": {"Economy": 495, "Premium Economy": 910, "Business": 2490, "First": 4650},
        "seatsRemaining": 9,
    },
    {
        "id": "MR-214-SFO-NRT",
        "flightNumber": "MR 214",
        "airline": "Meridian Air",
        "originCode": "SFO",
        "originCity": "San Francisco",
        "destinationCode": "NRT",
        "destinationCity": "Tokyo",
        "departureTime": "11:30",
        "arrivalTime": "15:15",
        "duration": "10h 45m",
        "stops": 0,
        "aircraft": "Boeing 787-10",
        "terminal": "International Terminal",
        "gate": "G6",
        "fares": {"Economy": 780, "Premium Economy": 1390, "Business": 3420, "First": 6200},
        "seatsRemaining": 11,
    },
    {
        "id": "MR-305-JFK-LAX",
        "flightNumber": "MR 305",
        "airline": "Meridian Air",
        "originCode": "JFK",
        "originCity": "New York",
        "destinationCode": "LAX",
        "destinationCity": "Los Angeles",
        "departureTime": "08:00",
        "arrivalTime": "11:15",
        "duration": "6h 15m",
        "stops": 0,
        "aircraft": "Airbus A321neo",
        "terminal": "Terminal 4",
        "gate": "A14",
        "fares": {"Economy": 285, "Premium Economy": 510, "Business": 1180, "First": 1950},
        "seatsRemaining": 19,
    },
    {
        "id": "MR-319-JFK-LAX",
        "flightNumber": "MR 319",
        "airline": "Meridian Air",
        "originCode": "JFK",
        "originCity": "New York",
        "destinationCode": "LAX",
        "destinationCity": "Los Angeles",
        "departureTime": "14:40",
        "arrivalTime": "18:05",
        "duration": "6h 25m",
        "stops": 0,
        "aircraft": "Boeing 787-9",
        "terminal": "Terminal 4",
        "gate": "A19",
        "fares": {"Economy": 315, "Premium Economy": 560, "Business": 1290, "First": 2150},
        "seatsRemaining": 7,
    },
    {
        "id": "MR-412-LHR-CDG",
        "flightNumber": "MR 412",
        "airline": "Meridian Air",
        "originCode": "LHR",
        "originCity": "London",
        "destinationCode": "CDG",
        "destinationCity": "Paris",
        "departureTime": "09:45",
        "arrivalTime": "12:05",
        "duration": "1h 20m",
        "stops": 0,
        "aircraft": "Airbus A220-300",
        "terminal": "Terminal 5",
        "gate": "A8",
        "fares": {"Economy": 145, "Premium Economy": 260, "Business": 480, "First": 890},
        "seatsRemaining": 22,
    },
    {
        "id": "MR-520-DXB-SIN",
        "flightNumber": "MR 520",
        "airline": "Meridian Air",
        "originCode": "DXB",
        "originCity": "Dubai",
        "destinationCode": "SIN",
        "destinationCity": "Singapore",
        "departureTime": "03:10",
        "arrivalTime": "14:40",
        "duration": "7h 30m",
        "stops": 0,
        "aircraft": "Airbus A350-1000",
        "terminal": "Terminal 3",
        "gate": "C12",
        "fares": {"Economy": 460, "Premium Economy": 840, "Business": 2150, "First": 3980},
        "seatsRemaining": 12,
    },
    {
        "id": "MR-618-DEL-BOM",
        "flightNumber": "MR 618",
        "airline": "Meridian Air",
        "originCode": "DEL",
        "originCity": "New Delhi",
        "destinationCode": "BOM",
        "destinationCity": "Mumbai",
        "departureTime": "07:20",
        "arrivalTime": "09:35",
        "duration": "2h 15m",
        "stops": 0,
        "aircraft": "Airbus A321neo",
        "terminal": "Terminal 3",
        "gate": "D4",
        "fares": {"Economy": 115, "Premium Economy": 210, "Business": 440, "First": 790},
        "seatsRemaining": 16,
    },
    {
        "id": "MR-704-SFO-JFK",
        "flightNumber": "MR 704",
        "airline": "Meridian Air",
        "originCode": "SFO",
        "originCity": "San Francisco",
        "destinationCode": "JFK",
        "destinationCity": "New York",
        "departureTime": "07:45",
        "arrivalTime": "16:15",
        "duration": "5h 30m",
        "stops": 0,
        "aircraft": "Boeing 787-9",
        "terminal": "Terminal 2",
        "gate": "D11",
        "fares": {"Economy": 295, "Premium Economy": 540, "Business": 1240, "First": 2100},
        "seatsRemaining": 15,
    },
    {
        "id": "MR-812-ORD-CDG",
        "flightNumber": "MR 812",
        "airline": "Meridian Air",
        "originCode": "ORD",
        "originCity": "Chicago",
        "destinationCode": "CDG",
        "destinationCity": "Paris",
        "departureTime": "17:30",
        "arrivalTime": "08:45",
        "duration": "8h 15m",
        "stops": 0,
        "aircraft": "Airbus A350-900",
        "terminal": "Terminal 1",
        "gate": "C20",
        "fares": {"Economy": 590, "Premium Economy": 1050, "Business": 2780, "First": 5100},
        "seatsRemaining": 8,
    },
]

_dynamic_flight_cache: dict[str, dict[str, Any]] = {}


def _airport_result(ap: dict[str, Any]) -> dict[str, str]:
    return {"code": ap["code"], "city": ap["city"], "terminal": ap["hubTerminal"]}


def find_known_airport(query: str) -> dict[str, str] | None:
    """Return a served airport for the query, or None if it is not in the network.

    Exact code/city/alias matches win first. Otherwise an alias must appear as a
    whole word (so "la" matches "LA airport" but not "Atlanta" or "Dallas").
    """
    lower = " ".join(query.strip().lower().split())
    if not lower:
        return None

    for ap in AIRPORTS:
        if lower in (ap["code"].lower(), ap["city"].lower()) or lower in ap["aliases"]:
            return _airport_result(ap)

    best: tuple[int, dict[str, Any]] | None = None
    for ap in AIRPORTS:
        for alias in ap["aliases"]:
            if re.search(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", lower):
                # Prefer the longest alias so "new delhi" beats a shorter overlap.
                if best is None or len(alias) > best[0]:
                    best = (len(alias), ap)
    return _airport_result(best[1]) if best else None


def served_cities() -> list[str]:
    return [f"{ap['city']} ({ap['code']})" for ap in AIRPORTS]


def resolve_airport(query: str) -> dict[str, str]:
    cleaned = query.strip()

    known = find_known_airport(cleaned)
    if known:
        return known

    letters_only = "".join(ch for ch in cleaned if ch.isalpha()).upper()
    code = letters_only if len(letters_only) == 3 else (letters_only[:3] or "INT").ljust(3, "X")
    if len(cleaned) == 3 and cleaned.isupper():
        city = cleaned
    else:
        city = " ".join(w[0].upper() + w[1:].lower() for w in cleaned.split() if w)

    return {"code": code, "city": city or code, "terminal": "Terminal 1"}


def _hash_seed(text: str) -> int:
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return abs(h)


def _add_minutes(hh: int, mm: int, add_mins: int) -> str:
    total = (hh * 60 + mm + add_mins) % (24 * 60)
    return f"{total // 60:02d}:{total % 60:02d}"


def search_flight_inventory(
    origin: str,
    destination: str,
    cabin_class: str | None = None,
    nonstop_only: bool = False,
) -> list[dict[str, Any]]:
    orig = find_known_airport(origin)
    dest = find_known_airport(destination)
    # Never invent flights to airports outside the network, or to the same airport.
    if not orig or not dest or orig["code"] == dest["code"]:
        return []

    results: list[dict[str, Any]] = [
        f
        for f in FEATURED_FLIGHTS
        if f["originCode"] == orig["code"] and f["destinationCode"] == dest["code"]
    ]

    seed = _hash_seed(f"{orig['code']}-{dest['code']}")
    base_duration_mins = 115 + (seed % 440)
    base_economy = round((130 + base_duration_mins * 0.92) / 5) * 5

    templates = [
        {
            "dep_h": 7 + (seed % 3),
            "dep_m": [10, 25, 40, 55][seed % 4],
            "extra_mins": 0,
            "stops": 0,
            "price_mult": 1.0,
            "aircraft": "Airbus A350-900" if base_duration_mins > 340 else "Airbus A321neo",
            "airline": "Meridian Air",
            "prefix": "MR",
            "num_base": 140 + (seed % 210),
        },
        {
            "dep_h": 13 + (seed % 3),
            "dep_m": [0, 15, 35, 50][(seed + 1) % 4],
            "extra_mins": 10,
            "stops": 0,
            "price_mult": 1.08,
            "aircraft": "Boeing 787-9" if base_duration_mins > 300 else "Airbus A220-300",
            "airline": "Meridian Air",
            "prefix": "MR",
            "num_base": 410 + (seed % 290),
        },
        {
            "dep_h": 18 + (seed % 4),
            "dep_m": [5, 20, 45][(seed + 2) % 3],
            "extra_mins": 95,
            "stops": 1,
            "price_mult": 0.84,
            "aircraft": "Boeing 737 MAX 9",
            "airline": "Meridian Connect",
            "prefix": "MC",
            "num_base": 710 + (seed % 240),
        },
    ]

    gates = ["A", "B", "C", "D"]
    for tpl in templates:
        if len(results) >= 3:
            break
        if nonstop_only and tpl["stops"] > 0:
            continue

        total_mins = base_duration_mins + tpl["extra_mins"]
        dur_h = total_mins // 60
        dur_m = total_mins % 60
        econ_fare = round((base_economy * tpl["price_mult"]) / 5) * 5
        flight_id = f"{tpl['prefix']}-{tpl['num_base']}-{orig['code']}-{dest['code']}"

        if any(r["id"] == flight_id for r in results):
            continue

        option: dict[str, Any] = {
            "id": flight_id,
            "flightNumber": f"{tpl['prefix']} {tpl['num_base']}",
            "airline": tpl["airline"],
            "originCode": orig["code"],
            "originCity": orig["city"],
            "destinationCode": dest["code"],
            "destinationCity": dest["city"],
            "departureTime": f"{tpl['dep_h']:02d}:{tpl['dep_m']:02d}",
            "arrivalTime": _add_minutes(tpl["dep_h"], tpl["dep_m"], total_mins),
            "duration": f"{dur_h}h {dur_m:02d}m",
            "stops": tpl["stops"],
            "aircraft": tpl["aircraft"],
            "terminal": orig["terminal"],
            "gate": f"{gates[seed % 4]}{4 + ((tpl['num_base'] + seed) % 24)}",
            "fares": {
                "Economy": econ_fare,
                "Premium Economy": round((econ_fare * 1.75) / 5) * 5,
                "Business": round((econ_fare * 4.1) / 10) * 10,
                "First": round((econ_fare * 6.9) / 10) * 10,
            },
            "seatsRemaining": 5 + ((seed + tpl["num_base"]) % 18),
        }

        _dynamic_flight_cache[flight_id] = option
        results.append(option)

    return results


def remember_flights(flights: list[dict[str, Any]]) -> None:
    """Keep searched flights (demo or live offers) so they can be selected by id or number."""
    for f in flights:
        _dynamic_flight_cache[f["id"]] = f


def find_flight_by_id_or_number(query: str) -> dict[str, Any] | None:
    cleaned = query.strip().lower()
    normalized = "".join(cleaned.split())

    for f in FEATURED_FLIGHTS:
        if f["id"].lower() == cleaned or "".join(f["flightNumber"].lower().split()) == normalized:
            return f

    for f in _dynamic_flight_cache.values():
        if f["id"].lower() == cleaned or "".join(f["flightNumber"].lower().split()) == normalized:
            return f

    return None
