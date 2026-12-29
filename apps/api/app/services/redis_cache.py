"""Small async Redis client for cache/rate-limit primitives.

Keeping this narrow avoids coupling the API to a particular Redis library.
"""

from __future__ import annotations

import asyncio
from urllib.parse import urlparse

from app.config import get_settings

# Opening a connection costs more than most cache reads, so a few stay open.
MAX_IDLE_CONNECTIONS = 16


class RedisCache:
    def __init__(self, url: str) -> None:
        parsed = urlparse(url)
        self.host = parsed.hostname or "localhost"
        self.port = parsed.port or 6379
        self.password = parsed.password
        self.database = int((parsed.path or "/0").lstrip("/") or 0)
        self.ssl = parsed.scheme == "rediss"
        self._idle: list[tuple[asyncio.StreamReader, asyncio.StreamWriter]] = []
        self._loop: asyncio.AbstractEventLoop | None = None

    async def _connect(self) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(self.host, self.port, ssl=self.ssl), timeout=0.5
        )
        try:
            if self.password:
                await self._send(reader, writer, "AUTH", self.password)
            if self.database:
                await self._send(reader, writer, "SELECT", str(self.database))
        except BaseException:
            writer.close()
            raise
        return reader, writer

    def _take_idle(self) -> tuple[asyncio.StreamReader, asyncio.StreamWriter] | None:
        loop = asyncio.get_running_loop()
        if self._loop is not loop:
            # A connection belongs to the event loop that opened it.
            self._idle.clear()
            self._loop = loop
        while self._idle:
            reader, writer = self._idle.pop()
            if not reader.at_eof() and not writer.is_closing():
                return reader, writer
            writer.close()
        return None

    async def _command(self, *parts: str | bytes) -> bytes | int | list | None:
        """Run one command on an idle connection, opening one when none is free."""
        conn = self._take_idle() or await self._connect()
        reader, writer = conn
        try:
            reply = await self._send(reader, writer, *parts)
        except RuntimeError:
            # Redis answered with an error. The connection is still in step.
            self._release(conn)
            raise
        except BaseException:
            # A cancelled or broken exchange can leave a half-read reply behind.
            writer.close()
            raise
        self._release(conn)
        return reply

    def _release(self, conn: tuple[asyncio.StreamReader, asyncio.StreamWriter]) -> None:
        if len(self._idle) < MAX_IDLE_CONNECTIONS:
            self._idle.append(conn)
        else:
            conn[1].close()

    async def _read_reply(
        self, reader: asyncio.StreamReader
    ) -> bytes | int | list | None:
        marker = await reader.readexactly(1)
        line = await reader.readline()
        if marker == b"+":
            return line.rstrip(b"\r\n")
        if marker == b":":
            return int(line)
        if marker == b"$":
            size = int(line)
            if size < 0:
                return None
            value = await reader.readexactly(size)
            await reader.readexactly(2)
            return value
        if marker == b"*":
            n = int(line)
            if n < 0:
                return None
            return [await self._read_reply(reader) for _ in range(n)]
        if marker == b"-":
            raise RuntimeError(line.decode(errors="replace").strip())
        return None

    async def _send(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        *parts: str | bytes,
    ) -> bytes | int | list | None:
        values = [part if isinstance(part, bytes) else part.encode() for part in parts]
        payload = [f"*{len(values)}\r\n".encode()]
        for value in values:
            payload.extend([f"${len(value)}\r\n".encode(), value, b"\r\n"])
        writer.writelines(payload)
        await writer.drain()
        return await self._read_reply(reader)

    async def get(self, key: str) -> bytes | None:
        value = await self._command("GET", key)
        return value if isinstance(value, bytes) else None

    async def setex(self, key: str, seconds: int, value: bytes) -> None:
        await self._command("SETEX", key, str(seconds), value)

    async def publish(self, channel: str, value: str) -> None:
        try:
            await self._command("PUBLISH", channel, value)
        except Exception:
            return

    async def increment_window(self, key: str, seconds: int) -> int:
        value = await self._command("INCR", key)
        count = int(value or 0)
        if count == 1:
            await self.expire(key, seconds)
        return count

    async def delete(self, key: str) -> None:
        await self._command("DEL", key)

    async def expire(self, key: str, seconds: int) -> None:
        await self._command("EXPIRE", key, str(seconds))

    async def sadd(self, key: str, member: str) -> None:
        await self._command("SADD", key, member)

    async def srem(self, key: str, member: str) -> None:
        await self._command("SREM", key, member)

    async def smembers(self, key: str) -> list[bytes]:
        value = await self._command("SMEMBERS", key)
        if not isinstance(value, list):
            return []
        return [item for item in value if isinstance(item, bytes)]


redis_cache = RedisCache(get_settings().redis_url)
