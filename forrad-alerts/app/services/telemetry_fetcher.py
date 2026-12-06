import logging
import os
from typing import Any, Dict, Optional
import httpx
import app.core.redis as core_redis
from app.models.telemetry_schemas import ForRadTelemetry

logger = logging.getLogger("forrad.telemetry_fetcher")

KBHM_URL = "https://api.weather.gov/stations/KBHM/observations/latest"
OM_URL = (
    "https://api.open-meteo.com/v1/forecast"
    "?latitude=33.5207&longitude=-86.8025"
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,"
    "surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m"
    "&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch"
)
USER_AGENT = os.getenv(
    "NWS_USER_AGENT",
    "ForRadWeatherApp/2.1 (https://forradwx.app; ops@forradwx.app)",
)
CACHE_KEY = "forrad:telemetry:current"
CACHE_TTL = 60
HTTP_TIMEOUT = httpx.Timeout(6.0, connect=3.0)


def _nested_dict(container: Dict[str, Any], key: str) -> Dict[str, Any]:
    """Safely extracts a nested JSON object even when the upstream key is literal null."""
    val = container.get(key)
    return val if isinstance(val, dict) else {}


def _nested_val(container: Dict[str, Any], key: str) -> Any:
    return _nested_dict(container, key).get("value")


def _c_to_f(c: Optional[float]) -> Optional[float]:
    return round((float(c) * 9.0 / 5.0) + 32.0, 1) if c is not None else None


def _pa_to_inhg(pa: Optional[float]) -> Optional[float]:
    return round(float(pa) / 3386.389, 2) if pa is not None and float(pa) > 0 else None


def _m_to_mi(m: Optional[float]) -> Optional[float]:
    return round(float(m) / 1609.344, 1) if m is not None and float(m) >= 0 else None


def _wind_mph(speed_prop: Dict[str, Any]) -> float:
    val = speed_prop.get("value") if isinstance(speed_prop, dict) else None
    if val is None:
        return 0.0
    unit_code = str(speed_prop.get("unitCode", "")).lower()
    try:
        numeric_speed = float(val)
        if "km_h" in unit_code:
            return round(numeric_speed * 0.621371, 1)
        if "m_s" in unit_code:
            return round(numeric_speed * 2.23694, 1)
        return round(numeric_speed, 1)
    except (ValueError, TypeError):
        return 0.0


async def _fetch_nws(client: httpx.AsyncClient) -> ForRadTelemetry:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/geo+json"}
    resp = await client.get(KBHM_URL, headers=headers, timeout=HTTP_TIMEOUT)
    resp.raise_for_status()

    payload = resp.json()
    props = payload.get("properties") if isinstance(payload, dict) else {}
    if not isinstance(props, dict):
        raise ValueError("KBHM response missing properties dictionary")

    temp_prop = _nested_dict(props, "temperature")
    t_val = temp_prop.get("value")
    t_qc = str(temp_prop.get("qualityControl") or "").strip().upper()
    if t_val is None or t_qc == "Z":
        raise ValueError(f"KBHM degraded: value={t_val}, qc={t_qc}")

    rh = _nested_val(props, "relativeHumidity")
    wdir = _nested_val(props, "windDirection")

    return ForRadTelemetry(
        timestamp=props.get("timestamp"),
        station_id="KBHM",
        temperature=_c_to_f(t_val),
        feels_like=_c_to_f(t_val),
        humidity=round(float(rh)) if rh is not None else None,
        dewpoint=_c_to_f(_nested_val(props, "dewpoint")),
        pressure=_pa_to_inhg(_nested_val(props, "barometricPressure")),
        wind_speed=_wind_mph(_nested_dict(props, "windSpeed")),
        wind_direction=round(float(wdir)) if wdir is not None else None,
        wind_gusts=_wind_mph(_nested_dict(props, "windGust")),
        weather_code=0,
        visibility=_m_to_mi(_nested_val(props, "visibility")),
        uv_index=0.0,
        icon_url=props.get("icon"),
        condition_text=props.get("textDescription") or "Clear",
        source="NWS LIVE (KBHM)",
    )


async def _fetch_open_meteo(client: httpx.AsyncClient) -> ForRadTelemetry:
    resp = await client.get(OM_URL, headers={"User-Agent": USER_AGENT}, timeout=HTTP_TIMEOUT)
    resp.raise_for_status()
    payload = resp.json()
    curr = payload.get("current") if isinstance(payload, dict) else {}
    if not isinstance(curr, dict):
        raise ValueError("Open-Meteo response missing current object")

    p_hpa = curr.get("surface_pressure")
    return ForRadTelemetry(
        timestamp=curr.get("time"),
        station_id="OM-KBHM",
        temperature=round(float(curr["temperature_2m"]), 1) if curr.get("temperature_2m") is not None else None,
        feels_like=round(float(curr["apparent_temperature"]), 1) if curr.get("apparent_temperature") is not None else None,
        humidity=round(float(curr["relative_humidity_2m"])) if curr.get("relative_humidity_2m") is not None else None,
        dewpoint=None,
        pressure=round(float(p_hpa) / 33.86389, 2) if p_hpa is not None else None,
        wind_speed=round(float(curr.get("wind_speed_10m") or 0.0), 1),
        wind_direction=round(float(curr["wind_direction_10m"])) if curr.get("wind_direction_10m") is not None else None,
        wind_gusts=round(float(curr.get("wind_gusts_10m") or 0.0), 1),
        weather_code=int(curr.get("weather_code") or 0),
        visibility=10.0,
        uv_index=0.0,
        icon_url=None,
        condition_text="Conditions Normal",
        source="OPEN-METEO FALLBACK",
    )


async def get_current_telemetry() -> ForRadTelemetry:
    r = core_redis.get_redis_client()
    if r:
        try:
            cached = await r.get(CACHE_KEY)
            if cached:
                decoded = cached.decode("utf-8") if isinstance(cached, bytes) else cached
                return ForRadTelemetry.model_validate_json(decoded)
        except Exception as exc:
            logger.warning("Redis read err (%s): %s", type(exc).__name__, exc)

    async with httpx.AsyncClient(follow_redirects=True, timeout=HTTP_TIMEOUT) as client:
        try:
            tel = await _fetch_nws(client)
        except Exception as exc:
            logger.warning(
                "[Circuit Breaker Tripped] %s: %s. Using Open-Meteo.",
                type(exc).__name__,
                exc,
            )
            tel = await _fetch_open_meteo(client)

    if r:
        try:
            await r.set(CACHE_KEY, tel.model_dump_json(), ex=CACHE_TTL)
        except Exception as exc:
            logger.warning("Redis write err (%s): %s", type(exc).__name__, exc)
    return tel


# Contract alias for telemetry router imports
fetch_and_sanitize_telemetry = get_current_telemetry
