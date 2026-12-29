"""Fernet encryption for plug-in secrets. Plaintext never leaves this module's return values."""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken


class SecretsKeyError(RuntimeError):
    """PLUGIN_SECRETS_KEY is missing, not a Fernet key, or cannot decrypt a stored secret."""


def encrypt_secret(plain: str, key: str) -> str:
    return _fernet(key).encrypt(plain.encode("utf-8")).decode("ascii")


def decrypt_secret(token: str, key: str) -> str:
    try:
        return _fernet(key).decrypt(token.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError) as exc:
        raise SecretsKeyError("Stored plug-in secret could not be decrypted") from exc


def _fernet(key: str) -> Fernet:
    raw = (key or "").strip()
    if not raw:
        raise SecretsKeyError("PLUGIN_SECRETS_KEY is not set")
    try:
        return Fernet(raw.encode("utf-8"))
    except (ValueError, TypeError) as exc:
        raise SecretsKeyError("PLUGIN_SECRETS_KEY is not a valid Fernet key") from exc
