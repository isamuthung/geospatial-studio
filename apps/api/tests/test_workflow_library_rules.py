"""Workflow library tombstone / revive rules."""


def can_upsert_disabled(*, enabled: bool, revive: bool) -> bool:
    if enabled:
        return True
    return revive


def test_revive_required_when_disabled():
    assert can_upsert_disabled(enabled=True, revive=False)
    assert not can_upsert_disabled(enabled=False, revive=False)
    assert can_upsert_disabled(enabled=False, revive=True)
