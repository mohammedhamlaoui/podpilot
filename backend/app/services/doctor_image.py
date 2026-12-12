"""Resolve only server-owned assets, never client URLs or paths."""
import base64
import hashlib

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool

from app.services import ai_security, supabase_service
from app.services.openrouter_service import _compress_image_for_ai, _download_image


async def prepare(owner, design_id, marketplace):
    from app.services.image_preview_service import ensure_ai_preview_for_design

    design = await run_in_threadpool(supabase_service.get_design_for_user, design_id, owner)
    if not design or (design.get("marketplace") or "redbubble") != marketplace:
        raise HTTPException(404, "Design not found in this marketplace.")
    key = design.get("image_r2_key")
    if not key:
        raise HTTPException(422, "Save an image for this design first.")
    ai_security.require_owned_key(owner, key)
    if design.get("ai_preview_r2_key"):
        ai_security.require_owned_key(owner, design["ai_preview_r2_key"])
    try:
        url, _, _ = await ensure_ai_preview_for_design(owner, design)
        raw = await _download_image(url, design.get("filename") or "design.png")
        if not raw:
            raise ValueError()
        jpeg = await run_in_threadpool(_compress_image_for_ai, raw)
    except Exception:
        raise HTTPException(503, "Could not read the design image. No credit used.") from None
    return ("data:image/jpeg;base64," + base64.b64encode(jpeg).decode("ascii"),
            hashlib.sha256(key.encode()).hexdigest()[:16])
