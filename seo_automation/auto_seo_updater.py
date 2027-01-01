#!/usr/bin/env python3
"""
Everappliance — Weekly Autonomous AI + Open-Meteo SEO Agent
Supports BOTH OpenRouter Free API Keys (OPENROUTER_API_KEY) and Google Gemini (GEMINI_API_KEY).
Runs every Monday via GitHub Actions:
1. Fetches live 7-day Illinois Tri-City weather (Naperville / Schaumburg / Aurora) from Open-Meteo.
2. Uses OpenRouter (with automatic free-model fallback) or Google Gemini to author a weather-matched residential appliance guide.
3. Enforces strict call-only conversion rules: ZERO emails, ZERO forms, ZERO prices or currency symbols.
4. Updates index.html (AUTO_SEO_ARTICLE_START..END), article:modified_time (any attribute order), and homepage <lastmod> in sitemap.xml.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import requests

NAPERVILLE_LAT = 41.7508
NAPERVILLE_LON = -88.1535
DISPATCH_PHONE = "+1 (877) 915-0217"
SITE_URL = "https://www.everappliance.com"

GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"

# Official OpenRouter free router first, followed by reliable free fallback models
OPENROUTER_MODELS_ENDPOINT = "https://openrouter.ai/api/v1/models"

# Official OpenRouter free router first; live active :free models are fetched dynamically at runtime
DEFAULT_OPENROUTER_FREE_MODELS = [
    "openrouter/free",
]

START_MARKER = "<!-- AUTO_SEO_ARTICLE_START -->"
END_MARKER = "<!-- AUTO_SEO_ARTICLE_END -->"


def resolve_repo_root() -> Path:
    here = Path(__file__).resolve().parent
    if (here / "index.html").exists():
        return here
    if (here.parent / "index.html").exists():
        return here.parent
    return Path.cwd()


def detect_providers() -> List[Tuple[str, str]]:
    """
    Return ordered list of (provider_name, api_key) tuples to attempt.
    Auto-detects OpenRouter keys (including sk-or- keys pasted into GEMINI_API_KEY).
    """
    pref = os.environ.get("AI_PROVIDER", "auto").strip().lower()
    or_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    gem_key = os.environ.get("GEMINI_API_KEY", "").strip()

    # Smart safeguard: if user put an OpenRouter key (sk-or-...) into GEMINI_API_KEY
    if not or_key and gem_key.startswith("sk-or-"):
        or_key = gem_key
        gem_key = ""

    providers: List[Tuple[str, str]] = []
    if pref == "openrouter":
        if or_key:
            providers.append(("openrouter", or_key))
    elif pref == "gemini":
        if gem_key:
            providers.append(("gemini", gem_key))
    else:
        # Default auto: prefer OpenRouter if configured, fall back to Gemini if also set
        if or_key:
            providers.append(("openrouter", or_key))
        if gem_key:
            providers.append(("gemini", gem_key))
    return providers


def fetch_live_openrouter_free_models(api_key: str, limit: int = 8) -> List[str]:
    """Query OpenRouter live catalog for currently active :free text models so retired IDs never 404."""
    try:
        r = requests.get(
            OPENROUTER_MODELS_ENDPOINT,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=20,
        )
        r.raise_for_status()
        items = r.json().get("data") or []
        live_free: List[str] = []
        for item in items:
            mid = str(item.get("id") or "").strip()
            if not mid.endswith(":free"):
                continue
            low = mid.lower()
            if any(skip in low for skip in ("vision", "vl", "audio", "embed", "whisper", "flux", "image")):
                continue
            pricing = item.get("pricing") or {}
            if str(pricing.get("prompt", "0")) in ("0", "0.0", "0.00"):
                live_free.append(mid)
            if len(live_free) >= limit:
                break
        return live_free
    except Exception:
        return []


def get_openrouter_models(api_key: str = "") -> List[str]:
    custom = os.environ.get("OPENROUTER_MODEL", "").strip()
    models: List[str] = []
    if custom:
        models.append(custom)
    for m in DEFAULT_OPENROUTER_FREE_MODELS:
        if m not in models:
            models.append(m)
    if api_key:
        for m in fetch_live_openrouter_free_models(api_key):
            if m not in models:
                models.append(m)
    return models


def fetch_illinois_weather(retries: int = 3) -> Dict[str, Any]:
    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={NAPERVILLE_LAT}&longitude={NAPERVILLE_LON}"
        "&current=temperature_2m,apparent_temperature,precipitation"
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum"
        "&temperature_unit=fahrenheit&precipitation_unit=inch"
        "&timezone=America%2FChicago&forecast_days=7"
    )
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            r = requests.get(url, timeout=20)
            r.raise_for_status()
            data = r.json()
            cur = data.get("current", {})
            daily = data.get("daily", {})
            return {
                "current_temp_f": round(float(cur.get("temperature_2m", 31.0)), 1),
                "feels_like_f": round(float(cur.get("apparent_temperature", 23.0)), 1),
                "weekly_low_f": round(float(min(daily.get("temperature_2m_min") or [24.0])), 1),
                "weekly_high_f": round(float(max(daily.get("temperature_2m_max") or [42.0])), 1),
                "weekly_precip_in": round(float(sum(daily.get("precipitation_sum") or [0.0])), 2),
            }
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(2 * attempt)
    raise RuntimeError(f"Failed to fetch Open-Meteo Illinois weather after {retries} attempts: {last_err}")


def sanitize_output(text: str) -> str:
    cleaned = re.sub(r"\$\s*\d[\d,.\s]*", "diagnostic evaluation", text)
    cleaned = cleaned.replace("$", "")
    cleaned = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", DISPATCH_PHONE, cleaned)
    cleaned = re.sub(r"<\s*/?\s*(form|input|textarea|select|button)[^>]*>", "", cleaned, flags=re.I)
    return re.sub(r"\s+", " ", cleaned).strip()


def _parse_ai_json(raw_text: str) -> Dict[str, Any]:
    text = (raw_text or "").strip()
    # Strip <think>...</think> blocks emitted by reasoning models
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I).strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.S).strip()
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, flags=re.S)
        if not m:
            raise ValueError("AI output did not contain valid JSON.")
        obj = json.loads(m.group(0))

    badge = sanitize_output(str(obj.get("badge", "Weekly Illinois Tri-City Weather Alert")))
    headline = sanitize_output(str(obj.get("headline", "")))
    summary = sanitize_output(str(obj.get("summary", "")))
    raw_tips = obj.get("tips") or []
    tips: List[str] = [sanitize_output(str(x)) for x in raw_tips if sanitize_output(str(x))][:3]

    if not headline or not summary or len(tips) < 3:
        raise ValueError("AI JSON response was incomplete (missing headline, summary, or 3 tips).")

    return {
        "badge": badge or "Weekly Illinois Tri-City Weather Alert",
        "headline": headline,
        "summary": summary,
        "tips": tips,
    }


def build_prompt(weather: Dict[str, Any], today_iso: str) -> str:
    return (
        f"You are a Master Appliance Technician at Everappliance writing the weekly homeowner guide for {today_iso}.\n"
        f"Live Illinois Forecast (Naperville, Schaumburg & Aurora): Current {weather['current_temp_f']}F "
        f"(Feels {weather['feels_like_f']}F), 7-Day Low {weather['weekly_low_f']}F, "
        f"7-Day High {weather['weekly_high_f']}F, Precip {weather['weekly_precip_in']} in.\n"
        "STRICT RULES:\n"
        "1. Tailor advice to refrigerators, freezers, washers, dryers, dishwashers, and ovens in Naperville (60540-60565), Schaumburg (60173-60195), and Aurora (60502-60506).\n"
        "2. NEVER include any email address, form, price, or currency symbol.\n"
        f"3. Reference our 90-Day Warranty and direct phone {DISPATCH_PHONE}.\n"
        '4. Return valid JSON ONLY (no markdown, no extra text) with exact keys: "badge", "headline", "summary", and "tips" (array of exactly 3 short strings).'
    )


def generate_guide_via_openrouter(api_key: str, prompt: str) -> Dict[str, Any]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": SITE_URL,
        "X-Title": "Everappliance Weekly SEO Agent",
    }
    models = get_openrouter_models(api_key)
    errors: List[str] = []

    for model in models:
        # Retry openrouter/free up to 3 times on HTTP 429 (common during Monday cron peaks)
        max_rate_retries = 3 if model == "openrouter/free" else 1
        for rate_attempt in range(1, max_rate_retries + 1):
            rate_limited = False
            for use_json_mode in (True, False):
                payload: Dict[str, Any] = {
                    "model": model,
                    "messages": [
                        {
                            "role": "system",
                            "content": "You are a helpful SEO content writer that responds strictly in valid JSON.",
                        },
                        {"role": "user", "content": prompt},
                    ],
                    "temperature": 0.6,
                }
                if use_json_mode:
                    payload["response_format"] = {"type": "json_object"}

                try:
                    res = requests.post(OPENROUTER_ENDPOINT, headers=headers, json=payload, timeout=50)
                    if res.status_code == 400 and use_json_mode:
                        # Some free models do not support response_format=json_object; retry without it
                        continue
                    if res.status_code == 429 and rate_attempt < max_rate_retries:
                        wait_s = 10 * rate_attempt
                        print(f"[OpenRouter] {model} HTTP 429, retrying in {wait_s}s...")
                        time.sleep(wait_s)
                        rate_limited = True
                        break
                    if res.status_code in (404, 429, 502, 503, 504):
                        errors.append(f"{model}: HTTP {res.status_code}")
                        time.sleep(2)
                        break
                    res.raise_for_status()
                    data = res.json()
                    if "error" in data:
                        errors.append(f"{model}: {data['error']}")
                        break
                    choices = data.get("choices") or []
                    if not choices:
                        errors.append(f"{model}: empty choices")
                        break
                    raw_text = choices[0].get("message", {}).get("content", "")
                    parsed = _parse_ai_json(raw_text)
                    print(f"[OpenRouter] Generated guide using model: {model}")
                    return parsed
                except Exception as exc:
                    errors.append(f"{model}: {exc}")
                    if not use_json_mode:
                        break
            if not rate_limited:
                break

    raise RuntimeError("OpenRouter guide generation failed across all models: " + " | ".join(errors[:6]))


def generate_guide_via_gemini(api_key: str, prompt: str, retries: int = 3) -> Dict[str, Any]:
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            try:
                from google import genai  # type: ignore
                from google.genai import types  # type: ignore

                client = genai.Client(api_key=api_key)
                resp = client.models.generate_content(
                    model=GEMINI_MODEL,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        temperature=0.6,
                    ),
                )
                raw_text = resp.text or ""
            except ImportError:
                endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent?key={api_key}"
                payload = {
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json", "temperature": 0.6},
                }
                res = requests.post(endpoint, json=payload, timeout=45)
                res.raise_for_status()
                raw_text = res.json()["candidates"][0]["content"]["parts"][0]["text"]

            parsed = _parse_ai_json(raw_text)
            print(f"[Gemini] Generated guide using model: {GEMINI_MODEL}")
            return parsed
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(3 * attempt)

    raise RuntimeError(f"Gemini guide generation failed after {retries} attempts: {last_err}")


def generate_weekly_guide(weather: Dict[str, Any], today_iso: str) -> Dict[str, Any]:
    providers = detect_providers()
    if not providers:
        raise RuntimeError("Missing API key: set OPENROUTER_API_KEY (recommended for free tier) or GEMINI_API_KEY.")

    prompt = build_prompt(weather, today_iso)
    errors: List[str] = []
    for provider, key in providers:
        try:
            if provider == "openrouter":
                return generate_guide_via_openrouter(key, prompt)
            return generate_guide_via_gemini(key, prompt)
        except Exception as exc:
            errors.append(f"{provider}: {exc}")

    raise RuntimeError("All configured AI providers failed: " + " ; ".join(errors))


def build_article_block(article: Dict[str, Any], weather: Dict[str, Any], today_iso: str) -> str:
    tips_li = "".join(
        f'<li style="margin-bottom:5px;">✓ {html.escape(t)}</li>' for t in article["tips"]
    )
    return f"""{START_MARKER}
<div class="sec-hover-card" style="border-color:#0284c7;background:linear-gradient(135deg,#ffffff 0%,#f0f9ff 100%);">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
    <span style="background:#003B5C;color:#22d3ee;font-size:0.72rem;font-weight:800;padding:4px 11px;border-radius:999px;text-transform:uppercase;">🤖 {html.escape(article['badge'])}</span>
    <span style="font-size:0.78rem;color:#64748b;font-weight:700;">Updated {today_iso} • Illinois {weather['current_temp_f']}°F (7-Day Low {weather['weekly_low_f']}°F)</span>
  </div>
  <h3 style="font-size:1.22rem;color:#003B5C;margin-bottom:8px;">{html.escape(article['headline'])}</h3>
  <p style="color:#475569;font-size:0.92rem;margin-bottom:10px;">{html.escape(article['summary'])}</p>
  <ul style="list-style:none;padding:0;margin:0;font-size:0.88rem;color:#1e293b;font-weight:600;">{tips_li}</ul>
</div>
{END_MARKER}"""


def update_modified_time_meta(html_text: str, today_iso: str) -> str:
    """Update article:modified_time meta tag regardless of attribute order or name/property usage."""
    tag_re = re.compile(
        r'<meta\s+[^>]*?(?:property|name)="article:modified_time"[^>]*?/?>',
        flags=re.I,
    )
    if tag_re.search(html_text):
        return tag_re.sub(
            f'<meta property="article:modified_time" content="{today_iso}"/>',
            html_text,
            count=1,
        )
    return html_text


def update_homepage_sitemap_lastmod(sitemap_text: str, today_iso: str) -> str:
    """Update only the homepage <lastmod> in sitemap.xml so Google sees accurate freshness signals."""
    home_re = re.compile(
        r'(<url>\s*<loc>https://www\.everappliance\.com/(?:index\.html)?</loc>\s*<lastmod>)[^<]+(</lastmod>)',
        flags=re.S,
    )
    if home_re.search(sitemap_text):
        return home_re.sub(rf"\g<1>{today_iso}\g<2>", sitemap_text, count=1)
    return re.sub(r"<lastmod>[^<]+</lastmod>", f"<lastmod>{today_iso}</lastmod>", sitemap_text, count=1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Everappliance Weekly AI SEO Updater (OpenRouter + Gemini)")
    parser.add_argument("--dry-run", action="store_true", help="Validate markers, provider detection, and files without calling APIs or writing changes.")
    args = parser.parse_args()

    root = resolve_repo_root()
    index_file = root / "index.html"
    sitemap_file = root / "sitemap.xml"
    if not index_file.exists():
        print("index.html not found", file=sys.stderr)
        return 1

    html_text = index_file.read_text(encoding="utf-8")
    pattern = re.compile(re.escape(START_MARKER) + r".*?" + re.escape(END_MARKER), flags=re.S)
    if not pattern.search(html_text):
        raise RuntimeError("AUTO_SEO_ARTICLE_START / END markers missing in index.html")

    if args.dry_run:
        has_meta = bool(re.search(r'(?:property|name)="article:modified_time"', html_text, flags=re.I))
        detected = [p for p, _ in detect_providers()] or ["none"]
        print(
            f"[DRY-RUN OK] root={root}, markers=OK, article:modified_time={has_meta}, "
            f"sitemap={sitemap_file.exists()}, phone={DISPATCH_PHONE}, providers={','.join(detected)}"
        )
        return 0

    today_iso = dt.date.today().isoformat()
    weather = fetch_illinois_weather()
    article = generate_weekly_guide(weather, today_iso)
    block = build_article_block(article, weather, today_iso)

    html_text = pattern.sub(lambda _: block, html_text, count=1)
    html_text = update_modified_time_meta(html_text, today_iso)
    index_file.write_text(html_text, encoding="utf-8")

    if sitemap_file.exists():
        sm = sitemap_file.read_text(encoding="utf-8")
        sm = update_homepage_sitemap_lastmod(sm, today_iso)
        sitemap_file.write_text(sm, encoding="utf-8")

    print(f"Updated Everappliance Weekly Guide ({today_iso}): {article['headline']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
