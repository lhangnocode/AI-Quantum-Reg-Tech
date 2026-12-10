from datetime import date

import numpy as np
import pytest
from fastapi import HTTPException

from app.services import portfolio_optimizer as po
from app.services.financial_data_sync import _weekly_rows

TICKERS = ["VNM", "MCH", "MCM", "SBT", "QNS", "KDC", "PAN", "IDP", "SAB"]


def test_ledoit_wolf_is_psd_and_keeps_total_variance():
    rng = np.random.default_rng(7)
    returns = rng.normal(0, 0.03, size=(40, 30))  # ít quan sát hơn số mã gấp rưỡi: ma trận mẫu suy biến
    shrunk, shrinkage = po._ledoit_wolf(returns)
    centered = returns - returns.mean(axis=0)
    sample = centered.T @ centered / len(returns)
    assert 0 <= shrinkage <= 1
    assert np.allclose(shrunk, shrunk.T)
    assert np.linalg.eigvalsh(shrunk).min() > 0
    assert np.trace(shrunk) == pytest.approx(np.trace(sample))


def test_ledoit_wolf_matches_sklearn():
    covariance = pytest.importorskip("sklearn.covariance")
    rng = np.random.default_rng(11)
    returns = rng.normal(0, 0.02, size=(104, 9)) @ rng.normal(0, 1, size=(9, 9))
    ours, shrinkage = po._ledoit_wolf(returns)
    reference = covariance.LedoitWolf().fit(returns)
    assert shrinkage == pytest.approx(reference.shrinkage_)
    assert np.allclose(ours, reference.covariance_)


def test_weekly_covariance_uses_24_months_of_data():
    rows = po._load_prices()
    sigma, market, market_variance, counts, window = po._annualized_covariance(rows, TICKERS, 2024)
    assert sigma.shape == (9, 9)
    assert np.allclose(sigma, sigma.T)
    assert np.linalg.eigvalsh(sigma).min() > 0
    assert window["windowStart"] <= "2022-12-31" < window["windowEnd"] == "2024-12-31"
    assert 100 <= len(market) <= 106
    assert window["commonObservations"] >= 100
    assert 0 < window["shrinkage"] < 1
    assert 0.01 < market_variance < 0.2
    eigenvalues = np.linalg.eigvalsh(sigma)
    assert eigenvalues.max() / eigenvalues.min() < 100


def test_insufficient_weekly_history_is_rejected():
    rows = po._load_prices()
    with pytest.raises(HTTPException) as error:
        po._annualized_covariance(rows, ["VNM", "MCM"], 2020)  # MCM chỉ có giá từ 12/2020
    assert error.value.status_code == 422
    assert "MCM" in str(error.value.detail)


def test_weekly_rows_split_year_end_week_and_skip_current_week():
    days = ["2024-12-27", "2024-12-30", "2024-12-31", "2025-01-02", "2025-01-03", "2025-01-06"]
    prices = {
        "VNINDEX": [{"date": d, "close": 1000.0 + i} for i, d in enumerate(days)],
        "VNM": [{"date": d, "close": 60.0 + i} for i, d in enumerate(days) if d != "2025-01-03"],
    }
    rows = _weekly_rows(prices, ["VNM", "VNINDEX"], today=date(2025, 1, 7))
    assert [row["date"] for row in rows] == ["2024-12-27", "2024-12-31", "2025-01-03"]
    assert rows[1]["VNM"] == "62"
    assert rows[2]["VNM"] == "63"  # VNM không khớp lệnh phiên 03/01: dùng phiên gần nhất trong cùng tuần
