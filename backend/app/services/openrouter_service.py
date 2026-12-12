"""OpenRouter AI listing content generation using Reka Edge."""
import base64
import hashlib
import io
import json
import mimetypes
import re
from typing import Any, Optional
import httpx
from app.services.ai_http import limited
from PIL import Image, ImageOps

import app.core.config as config
from app.services.logging_utils import error_type as safe_error_type, short_id


class OpenRouterListingError(Exception):
    """Exception raised when OpenRouter listing generation fails."""


MAX_SOURCE_IMAGE_BYTES = 15 * 1024 * 1024
AI_IMAGE_MAX_SIDE = 768
AI_IMAGE_JPEG_QUALITY = 80
LISTING_TITLE_MIN_CHARS = 40
LISTING_TITLE_MAX_CHARS = 60
LISTING_DESCRIPTION_MAX_CHARS = 200
LISTING_EXACT_TAG_COUNT = 14
TAG_MAX_CHARS = 34

TAG_STOP_WORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has",
    "in", "into", "is", "it", "its", "of", "on", "or", "that", "the",
    "this", "to", "with", "your"
}


LISTING_JSON_SCHEMA = {
    "name": "podpilot_listing",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "description": {"type": "string"},
            "primary_tag": {"type": "string"},
            "supporting_tags": {
                "type": "array",
                "items": {"type": "string"},
            },
        },
        "required": ["title", "description", "primary_tag", "supporting_tags"],
        "additionalProperties": False,
    },
}


def _stringify(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(item).strip() for item in value if str(item).strip())
    return str(value).strip()


def _metadata_snapshot(design: dict[str, Any], current_metadata: Optional[dict[str, Any]]) -> dict[str, str]:
    current = current_metadata or {}
    return {
        "filename": _stringify(current.get("filename") or design.get("filename")),
        "title": _stringify(current.get("title") or design.get("title")),
        "description": _stringify(current.get("description") or design.get("description")),
        "main_tag": _stringify(
            current.get("main_tag")
            or current.get("primary_tag")
            or design.get("primary_tag")
            or design.get("main_tag")
        ),
        "supporting_tags": _stringify(current.get("supporting_tags") or design.get("supporting_tags")),
    }


def _build_prompt(
    platform: str,
    metadata: dict[str, str],
    has_image: bool,
    correction_instruction: str = "",
) -> str:
    context = "\n".join(f"- {key}: {value or '(blank)'}" for key, value in metadata.items())
    image_line = (
        "Use the attached compressed design image as the primary source of truth."
        if has_image
        else "No image is available, so infer cautiously from filename and current metadata."
    )
    correction = f"\n\nCorrection request: {correction_instruction}" if correction_instruction else ""
    return f"""
Generate marketplace listing metadata based only on what is visible in this image.
Use the visible subject, style, colors, readable text, mood, and likely buyer intent to write a polished seller listing.
Do not merely restate every obvious object or quote every small word in the image.
Do not invent objects that are not visible, but write the listing in a natural marketplace style.
Avoid generic phrases when possible.

Platform: {platform}
{image_line}

Current design context:
{context}
{correction}

Return ONLY valid JSON with this exact shape:
{{
  "title": "...",
  "description": "...",
  "primary_tag": "...",
  "supporting_tags": ["...", "..."]
}}

Rules:
- Title must be 40 to 60 characters, specific, readable, and sellable.
- Description must be one natural paragraph up to 200 characters. Aim for 160 to 200 characters when possible.
- Description should sell the design's vibe and use case without blandly saying only what is obvious.
- Describe visible subject, style, colors, mood, and likely buyer or use case only when supported by the image.
- The primary tag must be 1 to 2 words maximum. Do not use a long hyphenated phrase.
- Good primary tag examples: kitchen decor, tea lover, floral mug, coffee art.
- Supporting tags must contain exactly 14 useful marketplace search tags.
- Supporting tags must not include or duplicate the primary tag.
- Supporting tags must match visible content, with no empty tags or duplicates.
- If the image has readable text, use the exact text when helpful.
- Do not mention Redbubble or TeePublic.
""".strip()


def _parse_json_response(text: str) -> dict[str, Any]:
    if not isinstance(text, str) or not text or len(text) > 32768:
        raise OpenRouterListingError("Invalid provider content.")
    raw = (text or "").strip()
    if raw.startswith("```"):
        raw = raw.strip("`").strip()
        if raw.lower().startswith("json"):
            raw = raw[4:].strip()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        start = raw.find("{")
        end = raw.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise OpenRouterListingError("AI returned invalid JSON.")
        try:
            data = json.loads(raw[start : end + 1])
        except json.JSONDecodeError as error:
            raise OpenRouterListingError("AI returned invalid JSON.") from error

    if not isinstance(data, dict):
        raise OpenRouterListingError("AI returned an unexpected response.")
    return data


def _safe_trim(text: str, max_len: int) -> str:
    """Trim a string safely at word boundaries under the max_len limit."""
    text = text.strip()
    if len(text) <= max_len:
        return text
    truncated = text[:max_len]
    last_space = truncated.rfind(" ")
    if last_space != -1:
        result = truncated[:last_space].rstrip(",.!? ")
        if result:
            return result
    return truncated


def _normalize_phrase_key(text: str) -> str:
    """Normalize a phrase for duplicate comparison."""
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _clean_tag_text(tag: str) -> str:
    cleaned = re.sub(r"\s+", " ", str(tag).replace("#", " ").lower()).strip(" ,;.")
    cleaned = _safe_trim(cleaned, TAG_MAX_CHARS).strip(" ,;.")
    return cleaned


def _title_case_phrase(text: str) -> str:
    minor_words = {"and", "or", "of", "the", "in", "on", "for", "with", "to"}
    words = re.findall(r"[a-z0-9]+", text.lower())
    if not words:
        return ""
    titled = []
    for index, word in enumerate(words):
        if index > 0 and word in minor_words:
            titled.append(word)
        else:
            titled.append(word.capitalize())
    return " ".join(titled)


def _tag_candidate_words(*texts: str) -> list[str]:
    source = " ".join(texts)
    words = [
        word.lower()
        for word in re.findall(r"[a-zA-Z][a-zA-Z0-9]{2,}", source)
        if word.lower() not in TAG_STOP_WORDS
    ]
    return list(dict.fromkeys(words))


def _fallback_tag_candidates(
    *,
    title: str,
    description: str,
    main_tag: str,
    metadata: dict[str, str],
) -> list[str]:
    words = _tag_candidate_words(
        title,
        description,
        metadata.get("filename", ""),
        metadata.get("title", ""),
        metadata.get("description", ""),
        metadata.get("supporting_tags", ""),
    )
    candidates: list[str] = []

    def add(value: str) -> None:
        cleaned = _clean_tag_text(value)
        if cleaned and cleaned not in candidates:
            candidates.append(cleaned)

    for index in range(len(words) - 1):
        add(f"{words[index]} {words[index + 1]}")
    for word in words:
        add(word)

    main_words = _tag_candidate_words(main_tag)
    if main_words:
        subject = main_words[0]
        add(f"{subject} lover")
        add(f"{subject} decor")
        add(f"{subject} gift")

    for generic in [
        "graphic art",
        "wall art",
        "sticker design",
        "shirt graphic",
        "print design",
        "retro style",
        "minimal style",
        "gift idea",
    ]:
        add(generic)

    return candidates


def _normalize_title_length(
    title: str,
    *,
    main_tag: str,
    tags: list[str],
    metadata: dict[str, str],
) -> str:
    normalized = re.sub(r"\s+", " ", title).strip()
    normalized = _safe_trim(normalized, LISTING_TITLE_MAX_CHARS)
    if len(normalized) >= LISTING_TITLE_MIN_CHARS:
        return normalized

    candidates = tags + [main_tag] + _fallback_tag_candidates(
        title=normalized,
        description="",
        main_tag=main_tag,
        metadata=metadata,
    )
    title_key = _normalize_phrase_key(normalized)
    for candidate in candidates:
        addition = _title_case_phrase(candidate)
        if not addition:
            continue
        addition_key = _normalize_phrase_key(addition)
        if addition_key and addition_key in title_key:
            continue
        proposed = f"{normalized} {addition}".strip()
        if len(proposed) <= LISTING_TITLE_MAX_CHARS:
            normalized = proposed
            title_key = _normalize_phrase_key(normalized)
        if len(normalized) >= LISTING_TITLE_MIN_CHARS:
            break

    if len(normalized) < LISTING_TITLE_MIN_CHARS:
        for suffix in ["Art Print", "Graphic", "Illustration"]:
            proposed = f"{normalized} {suffix}".strip()
            if len(proposed) <= LISTING_TITLE_MAX_CHARS:
                normalized = proposed
            if len(normalized) >= LISTING_TITLE_MIN_CHARS:
                break

    return _safe_trim(normalized, LISTING_TITLE_MAX_CHARS)


def _normalize_description_length(description: str) -> str:
    normalized = re.sub(r"\s+", " ", description).strip()
    normalized = _safe_trim(normalized, LISTING_DESCRIPTION_MAX_CHARS).strip()
    if normalized and normalized[-1] not in ".!?":
        normalized = f"{normalized}."
        if len(normalized) > LISTING_DESCRIPTION_MAX_CHARS:
            normalized = _safe_trim(normalized, LISTING_DESCRIPTION_MAX_CHARS).rstrip(".") + "."
    return normalized


def _shorten_primary_tag(tag: str) -> str:
    """Keep a model-provided primary tag to a gentle 1-2 word marketplace phrase."""
    cleaned = re.sub(r"[_\-]+", " ", tag.lower()).strip()
    for delimiter in [",", ";", "/", "\\", "|"]:
        if delimiter in cleaned:
            parts = [part.strip() for part in cleaned.split(delimiter) if part.strip()]
            cleaned = parts[0] if parts else ""
    words = re.findall(r"[a-z0-9]+", cleaned)
    return " ".join(words[:2])


def _is_forbidden_tag(tag: str) -> bool:
    """Only reject empty tags so normal AI listings are not over-blocked."""
    return not tag.lower().strip()


def _clean_filename_words(filename: str) -> list[str]:
    stem = re.sub(r"\.[a-z0-9]{2,5}$", "", filename.strip(), flags=re.IGNORECASE)
    stem = re.sub(r"[_\-]+", " ", stem)
    words = re.findall(r"[a-zA-Z]{3,}", stem)
    blocked = {"image", "design", "file", "upload", "untitled", "copy", "final", "print"}
    return [word.lower() for word in words if word.lower() not in blocked][:8]


def _fallback_listing(metadata: dict[str, str]) -> dict[str, Any]:
    words = _clean_filename_words(metadata.get("filename", ""))
    if words:
        title_words = words[:6]
        title = " ".join(word.capitalize() for word in title_words)
        main_keyword = " ".join(words[: min(4, len(words))])
        tags = list(dict.fromkeys(words + [main_keyword]))
    else:
        title = "Custom Visual Listing"
        main_keyword = "custom visual"
        tags = [
            "custom visual", "visual art", "print ready", "seller listing",
            "creative graphic", "wall art", "shirt graphic", "sticker design",
            "gift idea", "graphic art", "print design", "digital artwork",
            "decorative art", "marketplace art",
        ]

    return {
        "title": title,
        "description": f"{title} listing drafted from the uploaded file context; review the final title, tags, and description before publishing.",
        "main_tag": main_keyword,
        "tags": tags[:LISTING_EXACT_TAG_COUNT],
        "supporting_tags": ", ".join(tags[:LISTING_EXACT_TAG_COUNT]),
        "fallback_used": True,
    }


def _clean_and_normalize_metadata(
    data: dict[str, Any], platform: str, *, metadata: Optional[dict[str, str]] = None, require_tags_array: bool = False
) -> dict[str, Any]:
    """Normalize model output gently while preserving safe user-facing metadata."""
    for name in ("title", "description", "primary_tag", "main_tag", "main_keyword"):
        if name in data and not isinstance(data[name], str):
            raise OpenRouterListingError("Invalid provider field.")
    for name in ("tags", "supporting_tags"):
        values = data.get(name, [])
        if not isinstance(values, (str, list)) or (isinstance(values, list) and (
            len(values) > 100 or any(not isinstance(value, str) for value in values)
        )):
            raise OpenRouterListingError("Invalid provider tags.")
    metadata = metadata or {}
    title = _stringify(data.get("title"))
    description = _stringify(data.get("description"))
    main_tag = _stringify(data.get("primary_tag") or data.get("main_keyword") or data.get("main_tag"))
    
    # Extract raw supporting tags list
    tags_val = data.get("supporting_tags")
    if tags_val is None:
        tags_val = data.get("tags") or []
    if require_tags_array and not isinstance(tags_val, list):
        raise OpenRouterListingError("Supporting tags must be an array.")
    if isinstance(tags_val, str):
        raw_tags = [t.strip() for t in tags_val.split(",") if t.strip()]
    elif isinstance(tags_val, list):
        raw_tags = [_stringify(t) for t in tags_val if _stringify(t)]
    else:
        raw_tags = []

    # 1. Clean main tag: keep the best short 1-2 word phrase the model provided.
    main_tag_cleaned = _shorten_primary_tag(main_tag)
            
    if _is_forbidden_tag(main_tag_cleaned):
        salvaged = False
        for tag in raw_tags:
            candidate = _shorten_primary_tag(tag)
            if not _is_forbidden_tag(candidate):
                main_tag_cleaned = candidate
                salvaged = True
                break
        if not salvaged:
            raise OpenRouterListingError("Main tag is empty or invalid.")

    # 2. Clean supporting tags. The main tag must never appear in the
    # supporting tag list because marketplaces treat it as its own field.
    seen = {_normalize_phrase_key(main_tag_cleaned)}
    cleaned_tags = []
    candidate_tags = raw_tags + _fallback_tag_candidates(
        title=title,
        description=description,
        main_tag=main_tag_cleaned,
        metadata=metadata,
    )
    for tag in candidate_tags:
        cleaned_tag = _clean_tag_text(tag)
        if _is_forbidden_tag(cleaned_tag):
            continue
        tag_key = _normalize_phrase_key(cleaned_tag)
        if not tag_key or tag_key in seen:
            continue
        seen.add(tag_key)
        cleaned_tags.append(cleaned_tag)
        if len(cleaned_tags) >= LISTING_EXACT_TAG_COUNT:
            break
        
    if len(cleaned_tags) < LISTING_EXACT_TAG_COUNT:
        raise OpenRouterListingError("AI returned too few usable supporting tags.")

    title_trimmed = _normalize_title_length(
        title,
        main_tag=main_tag_cleaned,
        tags=cleaned_tags,
        metadata=metadata,
    )
    description_trimmed = _normalize_description_length(description)

    if not title_trimmed or not description_trimmed:
        raise OpenRouterListingError("Title or description is missing or invalid.")
    if len(title_trimmed) > LISTING_TITLE_MAX_CHARS:
        raise OpenRouterListingError("Title is too long.")
    if len(cleaned_tags) != LISTING_EXACT_TAG_COUNT:
        raise OpenRouterListingError("AI returned an invalid tag count.")

    return {
        "title": title_trimmed,
        "description": description_trimmed,
        "main_tag": main_tag_cleaned,
        "primary_tag": main_tag_cleaned,
        "tags": cleaned_tags[:LISTING_EXACT_TAG_COUNT],
        "supporting_tags": ", ".join(cleaned_tags),
    }


async def _download_image(image_url: str, filename: str) -> Optional[bytes]:
    if not image_url:
        return None

    try:
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=False) as client:
            response = await limited(client, "GET", image_url, maximum=MAX_SOURCE_IMAGE_BYTES)
    except httpx.HTTPError:
        return None

    if response.status_code >= 400:
        return None

    content_type = (response.headers.get("content-type") or "").split(";", 1)[0].strip()
    guessed, _ = mimetypes.guess_type(filename or "")
    if not content_type.startswith("image/") and not (guessed or "").startswith("image/"):
        return None

    content = response.content or b""
    if not content or len(content) > MAX_SOURCE_IMAGE_BYTES:
        return None
    return content


def _compress_image_for_ai(image_bytes: bytes) -> bytes:
    with Image.open(io.BytesIO(image_bytes)) as source:
        source.seek(0)
        image = ImageOps.exif_transpose(source)
        image.thumbnail((AI_IMAGE_MAX_SIDE, AI_IMAGE_MAX_SIDE), Image.Resampling.LANCZOS)

        if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
            rgba = image.convert("RGBA")
            background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
            flattened = Image.alpha_composite(background, rgba).convert("RGB")
        else:
            flattened = image.convert("RGB")

        output = io.BytesIO()
        flattened.save(output, format="JPEG", quality=AI_IMAGE_JPEG_QUALITY, optimize=True)
        return output.getvalue()


async def generate_listing_openrouter(
    *,
    design: dict[str, Any],
    platform: str,
    current_metadata: Optional[dict[str, Any]] = None,
    image_url: str = "",
    fallback_image_url: str = "",
    image_bytes: Optional[bytes] = None,
    image_mime_type: str = "",
    model: str = "",
    timeout_seconds: float = 60.0,
    structured_output: bool = False,
    require_tags_array: bool = False,
    provider_label: str = "openrouter",
) -> dict[str, Any]:
    if not config.OPENROUTER_API_KEY:
        raise OpenRouterListingError("OpenRouter API key is not configured.")

    import logging
    logger = logging.getLogger("podpilot.ai")
    metadata = _metadata_snapshot(design, current_metadata)
    image_payload_base64 = ""
    image_source_bytes: Optional[bytes] = None

    image_source_label = "local" if image_bytes else ("cdn" if image_url and "cdn.podpilot.space" in image_url else ("proxy" if image_url else "none"))

    if image_bytes:
        if len(image_bytes) <= MAX_SOURCE_IMAGE_BYTES:
            image_source_bytes = image_bytes
    elif image_url:
        image_source_bytes = await _download_image(image_url, metadata.get("filename", ""))
        if image_source_bytes is None and fallback_image_url:
            logger.info(
                "[PodPilot][AI Listing] image source fallback designId=%s from=%s to=proxy",
                short_id(design.get("id")),
                image_source_label,
            )
            image_source_label = "proxy"
            image_source_bytes = await _download_image(fallback_image_url, metadata.get("filename", ""))

    logger.info(
        "[PodPilot][AI Listing] image source=%s designId=%s",
        image_source_label,
        short_id(design.get("id")),
    )

    if image_source_bytes:
        try:
            ai_image_bytes = _compress_image_for_ai(image_source_bytes)
            image_hash_prefix = hashlib.sha256(ai_image_bytes).hexdigest()[:12]
            image_payload_base64 = f"data:image/jpeg;base64,{base64.b64encode(ai_image_bytes).decode('ascii')}"
            logger.info(
                "[PodPilot][AI Listing] received designId=%s imageBytes=%d imageHashPrefix=%s",
                short_id(design.get("id")),
                len(ai_image_bytes),
                image_hash_prefix,
            )
        except Exception as image_error:
            logger.warning(
                "openrouter_ai_image_prepare_failed design_id=%s error_type=%s",
                short_id(design.get("id")),
                safe_error_type(image_error),
            )
    else:
        logger.info(
            "[PodPilot][AI Listing] received designId=%s imageBytes=0 imageHashPrefix=",
            short_id(design.get("id")),
        )

    prompt_str = _build_prompt(platform, metadata, bool(image_payload_base64))

    content_list: list[dict[str, Any]] = [{"type": "text", "text": prompt_str}]
    if image_payload_base64:
        content_list.append({
            "type": "image_url",
            "image_url": {
                "url": image_payload_base64
            }
        })

    selected_model = config.allowed_listing_model(model or config.OPENROUTER_MODEL)
    payload = {
        "model": selected_model,
        "messages": [
            {
                "role": "user",
                "content": content_list
            }
        ],
        "temperature": 0.2,
        "max_tokens": 1400
    }
    if structured_output:
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": LISTING_JSON_SCHEMA,
        }

    headers = {
        "Authorization": f"Bearer {config.OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://podpilot.space",
        "X-Title": "PodPilot"
    }

    if config.DEBUG:
        logger.debug("openrouter_request model=%s has_image=%s", payload["model"], bool(image_payload_base64))

    try:
        # First attempt
        try:
            async with httpx.AsyncClient(timeout=timeout_seconds) as client:
                response = await limited(client, "POST",
                    "https://openrouter.ai/api/v1/chat/completions",
                    json=payload,
                    headers=headers
                )
            if response.status_code >= 400:
                if response.status_code == 401:
                    raise OpenRouterListingError("AI provider authentication failed. Check OpenRouter API key.")
                raise OpenRouterListingError(f"OpenRouter API returned status code {response.status_code}")
            
            data = response.json()
            content = data["choices"][0]["message"]["content"]
            if config.DEBUG:
                logger.debug("openrouter_response_received chars=%d", len(content or ""))
            parsed = _parse_json_response(content)
            normalized = _clean_and_normalize_metadata(
                parsed,
                platform,
                metadata=metadata,
                require_tags_array=require_tags_array,
            )
            logger.info(
                "ai_listing_provider=%s ai_listing_model=%s",
                provider_label,
                selected_model,
            )
        except Exception as first_error:
            if isinstance(first_error, httpx.HTTPError) or (
                isinstance(first_error, OpenRouterListingError)
                and str(first_error).startswith(("AI provider authentication failed", "OpenRouter API returned status"))
            ):
                raise first_error
            # Retry once
            logger.warning("[PodPilot][AI Listing] retry designId=%s reason=%s", short_id(design.get("id")), safe_error_type(first_error))
            
            retry_prompt_str = _build_prompt(
                platform,
                metadata,
                bool(image_payload_base64),
                "Your previous listing failed validation. Return a 40 to 60 character title, one polished description under 200 characters, one primary tag, and exactly 14 supporting tags that do not include the primary tag.",
            )
            
            retry_content_list: list[dict[str, Any]] = [{"type": "text", "text": retry_prompt_str}]
            if image_payload_base64:
                retry_content_list.append({
                    "type": "image_url",
                    "image_url": {
                        "url": image_payload_base64
                    }
                })
            
            retry_payload = {
                "model": selected_model,
                "messages": [
                    {
                        "role": "user",
                        "content": retry_content_list
                    }
                ],
                "temperature": 0.2,
                "max_tokens": 1400
            }
            
            # Retry without response_format so routed free models that do not
            # support structured outputs can still return repairable JSON.
            async with httpx.AsyncClient(timeout=timeout_seconds) as client:
                response = await limited(client, "POST",
                    "https://openrouter.ai/api/v1/chat/completions",
                    json=retry_payload,
                    headers=headers
                )
            if response.status_code >= 400:
                raise OpenRouterListingError(f"OpenRouter retry API returned status code {response.status_code}")
            
            data = response.json()
            content = data["choices"][0]["message"]["content"]
            if config.DEBUG:
                logger.debug("openrouter_retry_response_received chars=%d", len(content or ""))
            parsed = _parse_json_response(content)
            normalized = _clean_and_normalize_metadata(
                parsed,
                platform,
                metadata=metadata,
                require_tags_array=require_tags_array,
            )
            logger.info(
                "ai_listing_provider=%s ai_listing_model=%s",
                provider_label,
                selected_model,
            )
    except Exception as final_error:
        logger.warning("[PodPilot][AI Listing] fallback designId=%s reason=%s", short_id(design.get("id")), safe_error_type(final_error))
        try:
            normalized = _fallback_listing(metadata)
            normalized = _clean_and_normalize_metadata(
                normalized,
                platform,
                metadata=metadata,
                require_tags_array=False,
            )
        except Exception as fallback_error:
            raise OpenRouterListingError(str(fallback_error) or "AI listing failed validation.") from final_error

    return normalized
