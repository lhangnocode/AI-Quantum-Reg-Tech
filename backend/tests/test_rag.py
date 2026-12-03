"""RAG over system data files: chunking, retrieval, citation filtering and number checks. No network, fake LLM."""

from __future__ import annotations

import asyncio
import json

import pytest

from app.agents import chatbot
from app.domain.contracts import ChatMessage
from app.services import rag_index
from app.services.rag_index import RagIndex, build_chunks, unverified_numbers


def _record(ticker, year, z, zone, ri, esg, level=0, events=None):
    return {
        "ticker": ticker, "dataYear": year, "forecastYear": year + 1,
        "raw": {"totalAssets": 5124.5, "revenue": 1000.0},
        "calculated": {
            "altman": {"x1": 0.1, "x2": 0.2, "x3": 0.3, "x4": 0.4, "x5": 0.5, "zScore": z, "zone": zone, "rFinBase": 0.7, "rFinTotal": 0.7 + 0.1 * (level > 0)},
            "osint": {"penaltyLevel": level, "penalty": 0.1 if level else 0, "events": events or []},
            "returns": {"beta": 1.24, "riskFree": 0.03068, "marketRiskPremium": 0.0835, "capmExpected": ri, "adjustedPricePeriod": 0.16385},
            "esg": {"pillars": {"E": 0.49, "S": 0.62, "G": 0.64}, "total": esg},
        },
    }


@pytest.fixture()
def data(tmp_path):
    engine = {
        "records": [
            _record("PAN", 2024, 1.4091, "DISTRESS", 0.13422, 0.5762, 2, [{"authority": "Cục Thuế Hà Nội", "summary": "Khai sai thiếu thuế", "level": 2}]),
            _record("PAN", 2023, 1.9, "GREY", 0.10, 0.55),
            _record("VNM", 2024, 6.2, "SAFE", 0.079945, 0.6004),
        ],
        "companies": [],
        "penaltyTable": {"0": 0, "1": 0.05, "2": 0.1, "3": 0.2},
        "params": {"zDistress": 1.81, "zSafe": 2.99, "rFinMin": 0.1, "rFinMax": 0.7,
                   "market": {"2024": {"forecastYear": 2025, "riskFree": 0.03068, "marketRiskPremium": 0.0835, "source": "TPCP 10 năm"}}},
        "esgIndicators": {"2024": [{"code": "E_01", "name": "Tổng phát thải khí nhà kính (tấn CO2e)", "type": "Num", "polarity": "(-)",
                                    "values": {"VNM": 265030, "PAN": 77688, "SAB": None}}]},
    }
    companies = [{"ticker": "PAN", "name": "CTCP Tập đoàn PAN", "exchange": "HOSE", "subsector": "Nông nghiệp", "dataYear": 2024, "forecastYear": 2025},
                 {"ticker": "VNM", "name": "CTCP Sữa Việt Nam", "exchange": "HOSE", "subsector": "Sữa", "dataYear": 2024, "forecastYear": 2025}]
    events = [{"id": "wb-PAN-2024-8", "ticker": "PAN", "date": "2024-01", "decisionYear": 2024, "forecastYear": 2025, "type": "tax",
               "severity": 2, "penalty": 0.1, "title": "Khai sai thiếu thuế", "source": "Cục Thuế Hà Nội", "url": "https://example.test/pan"}]
    for name, payload in {"financial_engine.json": engine, "companies.json": companies, "osint_events.json": events,
                          "methodology.json": {"capm": "Ri = Rf + β × MRP", "calculatedMetrics": ["CAPM"]}}.items():
        (tmp_path / name).write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    prices = tmp_path / "prices.csv"
    prices.write_text("date,VNM,PAN,VNINDEX\n2024-01-31,60.5,15.46,1164.3\n2024-12-31,54.19,17.72,1266.78\n", encoding="utf-8")
    snapshot = tmp_path / "latest.json"
    snapshot.write_text(json.dumps({"provider": "VNDirect", "fetchedAt": "2026-12-01T10:00:00+07:00",
                                    "fundamentals": {"VNM": {"period": "2026-Q3", "reportDate": "2026-10-30",
                                                             "items": [{"label": "Doanh thu thuần", "value": 16500.2, "unit": "tỷ đồng"}]}}}),
                        encoding="utf-8")
    return RagIndex(build_chunks(tmp_path, prices, snapshot))


def test_every_file_becomes_sourced_chunks(data):
    ids = {c.id for c in data.chunks}
    assert {"engine:PAN:2024", "engine:VNM:2024", "company:PAN", "osint:wb-PAN-2024-8", "esg:E_01:2024",
            "method:params", "method:market:2024", "method:summary", "price:PAN:2024", "price:VNINDEX:2024", "vndirect:VNM"} <= ids
    pan = next(c for c in data.chunks if c.id == "engine:PAN:2024")
    assert "1,41" in pan.text and "13,42%" in pan.text and "Cục Thuế Hà Nội" in pan.text
    assert pan.source.startswith("data/generated/financial_engine.json")


def test_retrieval_prefers_asked_ticker_year_and_kind(data):
    assert data.search("Z-score của PAN năm 2024 là bao nhiêu?", k=3)[0][0].id == "engine:PAN:2024"
    assert data.search("giá PAN tháng 12 năm 2024", k=3)[0][0].id == "price:PAN:2024"
    assert data.search("PAN bị xử phạt vì gì?", k=3)[0][0].id in {"osint:wb-PAN-2024-8", "engine:PAN:2024"}
    assert data.search("phát thải khí nhà kính VNM", k=3)[0][0].id == "esg:E_01:2024"
    # follow-up without a ticker keeps the ticker from the earlier question
    assert data.search("còn năm 2023 thì sao?", k=2, context="Z-score của PAN")[0][0].id == "engine:PAN:2023"


def test_unverified_numbers_flags_only_figures_missing_from_cited_chunks(data):
    pan = [c for c in data.chunks if c.id == "engine:PAN:2024"]
    assert unverified_numbers("Z-Score của PAN năm 2024 là 1,41, vùng Distress; Ri 13,42%.", pan, "PAN năm 2024") == []
    assert unverified_numbers("Trung bình hai năm là 1,66.", pan) == ["1,66"]


def _run(monkeypatch, data, reply, question="Z-score của PAN năm 2024?", keys=True):
    monkeypatch.setattr(chatbot, "get_index", lambda: data)
    monkeypatch.setattr(chatbot, "_api_key", lambda provider: "test-key" if keys else "")
    seen = {}

    class FakeModel:
        def with_structured_output(self, *_args, **_kwargs):
            return self

        async def ainvoke(self, messages):
            seen["system"] = messages[0].content
            return reply

    monkeypatch.setattr(chatbot, "_build_model", lambda provider: FakeModel())
    result = asyncio.run(chatbot.answer([ChatMessage(role="user", content=question)], "auto"))
    return result, seen


def test_answer_injects_context_and_keeps_only_retrieved_citations(monkeypatch, data):
    reply = chatbot.ScopedReply(in_scope=True, answer="Z-Score của PAN năm 2024 là 1,41 (Distress) [engine:PAN:2024].",
                                citations=["engine:PAN:2024", "engine:XYZ:1999"])
    result, seen = _run(monkeypatch, data, reply)
    assert "[engine:PAN:2024]" in seen["system"] and "DỮ LIỆU HỆ THỐNG" in seen["system"]
    assert [s["id"] for s in result["sources"]] == ["engine:PAN:2024"]
    assert result["warnings"] == []


def test_answer_warns_when_a_number_is_not_in_the_sources(monkeypatch, data):
    reply = chatbot.ScopedReply(in_scope=True, answer="Z-Score trung bình của PAN là 1,66.", citations=["engine:PAN:2024"])
    result, _ = _run(monkeypatch, data, reply)
    assert result["warnings"] and "1,66" in result["warnings"][0]


def test_without_llm_key_returns_matching_records_verbatim(monkeypatch, data):
    result, _ = _run(monkeypatch, data, None, keys=False)
    assert result["provider"] == "retrieval"
    assert result["sources"][0]["id"] == "engine:PAN:2024"
    assert "1,41" in result["answer"]


def test_index_rebuilds_from_real_paths(monkeypatch, tmp_path):
    monkeypatch.setattr(rag_index, "DATA_DIR", tmp_path)
    monkeypatch.setattr(rag_index, "PRICE_PATH", tmp_path / "missing.csv")
    monkeypatch.setattr(rag_index, "SNAPSHOT_PATH", tmp_path / "missing.json")
    rag_index._cache.update(key=None, index=None)
    assert rag_index.get_index().chunks == []  # no data files → empty index, no crash
