from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.domain.contracts import ChatbotRequest

router = APIRouter(prefix="/api/v1/chatbot", tags=["chatbot"])


@router.post("/chat")
async def chat(body: ChatbotRequest) -> dict:
    if body.messages[-1].role != "user":
        raise HTTPException(status_code=400, detail="Tin nhắn cuối phải là câu hỏi của bạn.")
    if sum(len(message.content) for message in body.messages) > 16_000:
        raise HTTPException(status_code=413, detail="Lịch sử hội thoại vượt giới hạn cho phép.")

    from app.agents.chatbot import answer

    result = await answer(body.messages, body.provider)
    if "error" in result:
        status = 503 if "cấu hình" in result["error"].lower() or "không nhận được" in result["error"].lower() else 400
        raise HTTPException(status_code=status, detail=result["error"])
    return result


@router.get("/search")
def search_data(q: str = Query(min_length=2, max_length=500), k: int = Query(8, ge=1, le=20)) -> dict:
    """Retrieval step only (no LLM): the system-data chunks the assistant would receive for this question."""
    from app.services.rag_index import get_index

    results = get_index().search(q, k=k)
    return {"query": q, "results": [
        {"id": chunk.id, "title": chunk.title, "source": chunk.source, "text": chunk.text, "score": round(score, 3)}
        for chunk, score in results
    ]}
