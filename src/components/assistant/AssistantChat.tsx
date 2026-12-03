"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Bot, LoaderCircle, MessageCircle, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Provider = "auto" | "gemini" | "groq";
type Source = { id: string; title: string; source: string };
type ChatMessage = { role: "user" | "assistant"; content: string; provider?: string; sources?: Source[]; warnings?: string[] };

const WELCOME = "Xin chào! Tôi có thể hướng dẫn sử dụng QuantumRegTech, giải thích các chủ đề tài chính và tra cứu số liệu có trong hệ thống (chỉ số tài chính, ESG, sự kiện OSINT đã duyệt, giá tháng). Mỗi số liệu đều kèm nguồn trích từ file dữ liệu.";

export function AssistantChat() {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<Provider>("auto");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [open, messages, sending]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = input.trim();
    if (!question || sending) return;

    const next = [...messages, { role: "user" as const, content: question }];
    setMessages(next);
    setInput("");
    setError("");
    setSending(true);
    try {
      const response = await fetch("/api/chatbot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, messages: next.slice(-10).map(({ role, content }) => ({ role, content })) }),
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? "Trợ lý chưa thể trả lời lúc này.");
      setMessages([...next, { role: "assistant", content: payload.answer, provider: payload.provider, sources: payload.sources ?? [], warnings: payload.warnings ?? [] }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không gửi được câu hỏi.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 print:hidden sm:right-6 sm:bottom-6">
      {open && <section className="mb-3 flex h-[min(620px,calc(100dvh-110px))] w-[min(390px,calc(100vw-32px))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl" aria-label="Trợ lý QuantumRegTech">
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Bot className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Trợ lý QuantumRegTech</h2>
            <p className="text-[11px] text-muted-foreground">Hỏi về hệ thống, tài chính và số liệu</p>
          </div>
          <label className="sr-only" htmlFor="assistant-provider">Provider AI</label>
          <select id="assistant-provider" value={provider} onChange={(event) => setProvider(event.target.value as Provider)} className="h-8 rounded-md border bg-background px-2 text-xs">
            <option value="auto">Tự động</option>
            <option value="gemini">Gemini</option>
            <option value="groq">Groq</option>
          </select>
          <Button variant="ghost" size="icon-sm" aria-label="Đóng trợ lý" onClick={() => setOpen(false)}><X /></Button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
          <div className="max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-muted px-3 py-2.5 text-sm leading-relaxed">{WELCOME}</div>
          {messages.map((message, index) => <div key={`${message.role}-${index}`} className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cn("max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2.5 text-sm leading-relaxed", message.role === "user" ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm bg-muted")}>
              {message.content}
              {message.warnings?.map((warning) => <span key={warning} role="note" className="mt-2 block rounded-md bg-risk-grey/15 px-2 py-1 text-[11px]">{warning}</span>)}
              {message.sources?.length ? <details className="mt-2 text-[11px]">
                <summary className="cursor-pointer opacity-80">Nguồn dữ liệu ({message.sources.length})</summary>
                <ul className="mt-1 space-y-1">
                  {message.sources.map((source) => <li key={source.id}><span className="font-medium">{source.title}</span><span className="block font-mono text-[10px] opacity-70">{source.source}</span></li>)}
                </ul>
              </details> : null}
              {message.provider && <span className="mt-1 block text-[10px] opacity-60">{message.provider === "retrieval" ? "chỉ truy xuất dữ liệu (chưa có mô hình AI)" : message.provider}</span>}
            </div>
          </div>)}
          {sending && <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Đang suy nghĩ…</div>}
          {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
          <div ref={endRef} />
        </div>

        <form onSubmit={submit} className="border-t p-3">
          <div className="flex items-end gap-2 rounded-xl border bg-background p-2 focus-within:ring-2 focus-within:ring-ring/30">
            <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
            }} maxLength={4000} rows={2} placeholder="Nhập câu hỏi…" aria-label="Câu hỏi cho trợ lý" className="max-h-32 min-h-12 flex-1 resize-y bg-transparent px-1 py-1 text-sm outline-none placeholder:text-muted-foreground" />
            <Button type="submit" size="icon" aria-label="Gửi câu hỏi" disabled={!input.trim() || sending}><Send className="size-4" /></Button>
          </div>
          <p className="mt-1.5 text-center text-[10px] text-muted-foreground">Số liệu lấy từ dữ liệu hệ thống, có trích nguồn; không phải tư vấn đầu tư</p>
        </form>
      </section>}

      <Button onClick={() => setOpen((value) => !value)} className="ml-auto flex h-12 rounded-full px-4 shadow-lg" aria-expanded={open}>
        {open ? <X /> : <MessageCircle />}
        <span>{open ? "Đóng" : "Hỏi trợ lý"}</span>
      </Button>
    </div>
  );
}
