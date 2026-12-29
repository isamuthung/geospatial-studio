import asyncio

import pytest

from app.services.redis_cache import RedisCache


async def _server(replies):
    opened = []

    async def handle(reader, writer):
        opened.append(writer)
        try:
            while True:
                head = await reader.readline()
                if not head:
                    return
                for _ in range(int(head[1:])):
                    size = int((await reader.readline())[1:])
                    await reader.readexactly(size + 2)
                writer.write(replies.pop(0) if replies else b"$-1\r\n")
                await writer.drain()
        finally:
            writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    return server, server.sockets[0].getsockname()[1], opened


@pytest.mark.asyncio
async def test_commands_share_one_connection():
    server, port, opened = await _server([b"$2\r\nhi\r\n", b"$-1\r\n", b"-ERR no\r\n", b"$2\r\nok\r\n"])
    cache = RedisCache(f"redis://127.0.0.1:{port}/0")
    assert await cache.get("a") == b"hi"
    assert await cache.get("b") is None
    with pytest.raises(RuntimeError):
        await cache.get("c")
    assert await cache.get("d") == b"ok"
    assert len(opened) == 1
    server.close()


@pytest.mark.asyncio
async def test_a_dropped_connection_is_replaced():
    server, port, opened = await _server([b"$2\r\nhi\r\n", b"$2\r\nok\r\n"])
    cache = RedisCache(f"redis://127.0.0.1:{port}/0")
    assert await cache.get("a") == b"hi"
    opened[0].close()
    await asyncio.sleep(0.05)
    assert await cache.get("b") == b"ok"
    assert len(opened) == 2
    server.close()
