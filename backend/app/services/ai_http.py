"""Bound provider and signed image downloads, including responses without Content-Length."""
import httpx


async def limited(client, method, url, *, maximum=262144, **kwargs):
    async with client.stream(method, url, follow_redirects=False, **kwargs) as response:
        if response.is_redirect:
            raise httpx.HTTPError("Unexpected AI redirect")
        content = bytearray()
        if response.is_success:
            async for chunk in response.aiter_bytes(chunk_size=16384):
                if len(content) + len(chunk) > maximum:
                    raise httpx.HTTPError("AI response too large")
                content.extend(chunk)
        # Discard upstream error bodies, request credentials and signed URLs.
        return httpx.Response(
            response.status_code, content=bytes(content),
            headers={"content-type": response.headers.get("content-type", "")},
        )
