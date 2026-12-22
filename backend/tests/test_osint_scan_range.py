"""OSINT scans are limited to the last 6 or 12 months: anything longer is rejected before a job starts (no network)."""

from __future__ import annotations

import asyncio
from datetime import date, timedelta

import pytest
from fastapi import HTTPException

from app.api.routes import osint
from app.domain.contracts import OsintScanRequest


def test_rejects_range_longer_than_12_months():
    today = date.today()
    body = OsintScanRequest(tickers=["VNM"], from_date=today - timedelta(days=3 * 365), to_date=today)
    with pytest.raises(HTTPException) as error:
        asyncio.run(osint.create_osint_scan(body))
    assert error.value.status_code == 422
    assert "12 tháng" in error.value.detail
