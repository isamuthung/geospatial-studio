"""HTTP client for a plug-in. The platform calls the plug-in; the secret is a bearer header only."""

from __future__ import annotations

from typing import Any

import httpx

from app.config import get_settings
from app.plugins.manifest import Manifest, ManifestError, parse_manifest
from app.plugins.url_guard import PluginUrlRejected, assert_plugin_base_url

HEALTH_TIMEOUT_S = 5.0
MANIFEST_TIMEOUT_S = 10.0
# Large multi-ignition Initial Attack Outlook exports can take >60s to validate.
VALIDATE_TIMEOUT_S = 300.0
STATUS_TIMEOUT_S = 5.0
JOB_TIMEOUT_S = 30.0
SUGGEST_TIMEOUT_S = 5.0


class PluginClientError(Exception):
    """A plug-in response with a contract error code. The message never includes the secret."""

    def __init__(self, code: str, message: str, *, http_status: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


class PluginAuthError(PluginClientError):
    pass


class PluginUnreachable(PluginClientError):
    def __init__(self, message: str = "The plug-in did not respond.") -> None:
        super().__init__("UNREACHABLE", message)


class PluginContractError(PluginClientError):
    pass


class PluginClient:
    def __init__(self, transport: httpx.BaseTransport | None = None) -> None:
        self._transport = transport

    async def health(self, base_url: str) -> dict[str, Any]:
        return await self._request("GET", base_url, "/health", secret=None, timeout=HEALTH_TIMEOUT_S)

    async def manifest(self, base_url: str, secret: str) -> Manifest:
        payload = await self._request(
            "GET", base_url, "/manifest", secret=secret, timeout=MANIFEST_TIMEOUT_S
        )
        try:
            return parse_manifest(payload)
        except ManifestError as exc:
            raise PluginContractError("CONTRACT_VERSION", str(exc)) from exc

    async def suggest_profile(self, base_url: str, secret: str, body: dict[str, Any]) -> dict[str, Any]:
        return await self._request(
            "POST",
            base_url,
            "/profiles/suggest",
            secret=secret,
            timeout=SUGGEST_TIMEOUT_S,
            json_body=body,
        )

    async def validate(self, base_url: str, secret: str, body: dict[str, Any]) -> dict[str, Any]:
        return await self._request(
            "POST",
            base_url,
            "/validate",
            secret=secret,
            timeout=VALIDATE_TIMEOUT_S,
            json_body=body,
        )

    async def start_job(self, base_url: str, secret: str, body: dict[str, Any]) -> dict[str, Any]:
        return await self._request(
            "POST",
            base_url,
            "/jobs",
            secret=secret,
            timeout=JOB_TIMEOUT_S,
            json_body=body,
        )

    async def job_status(self, base_url: str, secret: str, job_id: str) -> dict[str, Any]:
        return await self._request(
            "GET",
            base_url,
            f"/jobs/{job_id}",
            secret=secret,
            timeout=STATUS_TIMEOUT_S,
        )

    async def cancel_job(self, base_url: str, secret: str, job_id: str) -> dict[str, Any]:
        return await self._request(
            "POST",
            base_url,
            f"/jobs/{job_id}/cancel",
            secret=secret,
            timeout=STATUS_TIMEOUT_S,
        )

    async def _request(
        self,
        method: str,
        base_url: str,
        path: str,
        *,
        secret: str | None,
        timeout: float,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        try:
            base_url = assert_plugin_base_url(
                base_url,
                allow_private=get_settings().plugin_allow_private_urls,
            )
        except PluginUrlRejected as exc:
            raise PluginClientError("URL_BLOCKED", exc.message) from exc
        url = base_url.rstrip("/") + path
        headers: dict[str, str] = {}
        if secret is not None:
            headers["Authorization"] = f"Bearer {secret}"
        try:
            async with httpx.AsyncClient(
                timeout=timeout,
                transport=self._transport,
                follow_redirects=False,
            ) as http:
                response = await http.request(method, url, headers=headers, json=json_body)
        except httpx.TimeoutException as exc:
            raise PluginUnreachable() from exc
        except httpx.HTTPError as exc:
            raise PluginUnreachable() from exc
        if response.status_code >= 400:
            raise _error_from_response(response)
        try:
            payload = response.json()
        except ValueError as exc:
            raise PluginClientError("BAD_REQUEST", "The plug-in returned a response that is not JSON.") from exc
        if not isinstance(payload, dict):
            raise PluginClientError("BAD_REQUEST", "The plug-in returned a response that is not an object.")
        return payload


def _error_from_response(response: httpx.Response) -> PluginClientError:
    code = "INTERNAL"
    message = "The plug-in request failed."
    try:
        body = response.json()
    except ValueError:
        body = None
    if isinstance(body, dict):
        raw_code = body.get("code")
        raw_message = body.get("message")
        if isinstance(raw_code, str) and raw_code.strip():
            code = raw_code.strip()
        if isinstance(raw_message, str) and raw_message.strip():
            message = raw_message.strip()
    if response.status_code == 401 or code == "AUTH":
        return PluginAuthError("AUTH", message or "The secret was rejected.", http_status=response.status_code)
    if response.status_code == 409 or code == "CONTRACT_VERSION":
        return PluginContractError(code if code != "INTERNAL" else "CONTRACT_VERSION", message, http_status=response.status_code)
    return PluginClientError(code, message, http_status=response.status_code)
