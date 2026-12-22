"use client";

import { useCallback, useState } from "react";

/**
 * Phân trang phía client. `resetKey` đổi (vd. bộ lọc/ô tìm kiếm) → tự về trang 1.
 * Trạng thái được suy ra khi render (không setState trong effect).
 */
export function usePagination<T>(items: T[], pageSize = 20, resetKey = "") {
  const [state, setState] = useState({ key: resetKey, page: 1 });
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(state.key === resetKey ? state.page : 1, pageCount);
  const setPage = useCallback((next: number) => setState({ key: resetKey, page: next }), [resetKey]);
  const start = (page - 1) * pageSize;
  return { page, pageCount, setPage, pageItems: items.slice(start, start + pageSize), start, end: Math.min(start + pageSize, items.length), total: items.length };
}

/**
 * Tải dần (lazy): chỉ render `step` phần tử đầu, thêm `step` phần tử mỗi khi phần tử canh (sentinel) cuộn tới gần
 * khung nhìn. Truyền `observeEnd` làm prop ref vào một phần tử rỗng ở cuối danh sách.
 */
export function useIncrementalList<T>(items: T[], step = 30, resetKey = "") {
  const [state, setState] = useState({ key: resetKey, count: step });
  const count = state.key === resetKey ? state.count : step;
  const hasMore = count < items.length;
  const showMore = useCallback(() => setState({ key: resetKey, count: count + step }), [resetKey, count, step]);
  // React 19: ref callback trả về hàm dọn dẹp, không cần useRef/useEffect.
  const observeEnd = useCallback((node: HTMLElement | null) => {
    if (!node || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) showMore(); }, { rootMargin: "200px" });
    io.observe(node);
    return () => io.disconnect();
  }, [hasMore, showMore]);
  return { visible: items.slice(0, count), hasMore, remaining: items.length - count, showMore, observeEnd };
}
