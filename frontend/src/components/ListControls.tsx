import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { listPageSize } from "../lib/api";
import { Button } from "./ui/button";
import "./list-controls.css";

export function useListControls() {
  const [search, setSearch] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const next = search.trim();
    if (next === keyword) return;
    const timer = window.setTimeout(() => {
      setKeyword(next);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [keyword, search]);

  return { page, setPage, search, setSearch, keyword };
}

export function ListSearch({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      maxLength={200}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ListPagination({
  page,
  pageSize = listPageSize,
  total,
  onPageChange,
  label = "Phân trang",
}: {
  page: number;
  pageSize?: number;
  total?: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  const lastPage = Math.max(1, Math.ceil((total ?? 0) / pageSize));

  useEffect(() => {
    if (total !== undefined && page > lastPage) onPageChange(lastPage);
  }, [lastPage, onPageChange, page, total]);

  if (total === undefined || total === 0 || page > lastPage) return null;
  return (
    <nav className="list-pagination" aria-label={label}>
      <span aria-live="polite">
        Trang {page} / {lastPage} · {total.toLocaleString("vi-VN")} kết quả
      </span>
      <Button
        variant="outline"
        disabled={page === 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft size={16} aria-hidden="true" /> Trước
      </Button>
      <Button
        variant="outline"
        disabled={page >= lastPage}
        onClick={() => onPageChange(page + 1)}
      >
        Sau <ChevronRight size={16} aria-hidden="true" />
      </Button>
    </nav>
  );
}
