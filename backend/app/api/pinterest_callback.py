import logging

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from app.services import pinterest_oauth, pinterest_trends

router = APIRouter()


class HideCode(logging.Filter):
    def filter(self, record):
        return "/api/pinterest/callback" not in record.getMessage()


logging.getLogger("uvicorn.access").addFilter(HideCode())


@router.get("/api/pinterest/callback", include_in_schema=False)
def callback(code: str = "", state: str = ""):
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
               "Content-Security-Policy": "default-src 'none'"}
    try:
        valid = pinterest_oauth.complete(state, code)
    except Exception:
        return PlainTextResponse("Pinterest authorization failed. Check app settings and reconnect.", 502, headers)
    if not valid:
        return PlainTextResponse("Invalid or expired Pinterest authorization.", 400, headers)
    try:
        pinterest_trends.refresh()
    except Exception:
        return PlainTextResponse("Pinterest connected. Keyword request failed. Check access.", 502, headers)
    return PlainTextResponse("Pinterest connected. US keywords updated. You can close this tab.", headers=headers)
