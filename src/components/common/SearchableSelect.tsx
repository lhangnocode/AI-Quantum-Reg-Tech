"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchOption = { value: string; label: string; group?: string; hint?: string };

/** Bỏ dấu tiếng Việt để gõ "duoc" vẫn tìm được "Dược phẩm". */
const fold = (text: string) => text.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Ô chọn có ô gõ tìm kiếm (thay cho <select> khi danh sách dài: 154 mã, 11 nhóm ngành).
 * Bàn phím: ↑/↓ di chuyển, Enter chọn, Esc đóng.
 * Khung xổ xuống render qua portal vào <body> (position: fixed) để không bị cắt bởi Card có overflow-hidden.
 */
export function SearchableSelect({ value, onChange, options, label, placeholder = "Chọn…", searchPlaceholder = "Gõ để tìm…", className }: {
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  /** Nhãn cho trình đọc màn hình. */
  label: string;
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number } | null>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value);

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return q ? options.filter((o) => fold(`${o.value} ${o.label} ${o.group ?? ""} ${o.hint ?? ""}`).includes(q)) : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Đặt khung theo vị trí ô chọn; lật lên trên nếu phía dưới không đủ chỗ. Cập nhật khi cuộn/đổi kích thước.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = root.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 8;
      const width = Math.min(Math.max(rect.width, 288), window.innerWidth - 2 * margin);
      const left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const flip = below < 240 && above > below;
      const maxHeight = Math.max(160, Math.min(380, (flip ? above : below) - 4));
      setPosition(flip ? { left, width, bottom: window.innerHeight - rect.top + 4, maxHeight } : { left, width, top: rect.bottom + 4, maxHeight });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  function toggle() {
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen((current) => !current);
  }

  function choose(option: SearchOption | undefined) {
    if (!option) return;
    onChange(option.value);
    setOpen(false);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(i + 1, filtered.length - 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (event.key === "Enter") { event.preventDefault(); choose(filtered[active]); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
  }

  return (
    <div ref={root} className={cn("relative", className)}>
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className="flex h-8 w-full min-w-40 items-center justify-between gap-2 rounded-md border bg-background px-2 text-left text-xs"
      >
        <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected?.label ?? placeholder}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {open && position && createPortal(
        <div
          ref={popup}
          style={{ position: "fixed", left: position.left, width: position.width, top: position.top, bottom: position.bottom }}
          className="z-[100] flex flex-col rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <div className="flex items-center gap-2 border-b px-2 pb-1">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(event) => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              placeholder={searchPlaceholder}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={filtered[active] ? `${listId}-${filtered[active].value}` : undefined}
              aria-label={`Tìm trong ${label}`}
              className="h-8 w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} style={{ maxHeight: position.maxHeight - 44 }} className="overflow-y-auto overscroll-contain py-1">
            {filtered.length === 0 && <li className="px-2 py-3 text-center text-xs text-muted-foreground">Không tìm thấy</li>}
            {filtered.map((option, index) => {
              const header = option.group && option.group !== filtered[index - 1]?.group ? option.group : null;
              return (
                <li key={option.value} role="presentation">
                  {header && <p className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{header}</p>}
                  <div
                    id={`${listId}-${option.value}`}
                    role="option"
                    aria-selected={option.value === value}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => { event.preventDefault(); choose(option); }}
                    className={cn("flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-xs", index === active && "bg-muted")}
                  >
                    <span className="min-w-0 truncate">{option.label}{option.hint && <span className="ml-1 text-muted-foreground">· {option.hint}</span>}</span>
                    {option.value === value && <Check className="size-3.5 shrink-0 text-primary" />}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  );
}
