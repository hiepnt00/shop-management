import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { listPageSize } from "../lib/api";
import { Button } from "./ui/button";
import "./list-controls.css";

const pageSizes = [10, listPageSize, 50, 100];

export function usePagination() {
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = useState(listPageSize);

  function setPageSize(size: number) {
    changePageSize(size);
    setPage(1);
  }

  return { page, setPage, pageSize, setPageSize };
}

export function useListControls() {
  const [search, setSearch] = useState("");
  const [keyword, setKeyword] = useState("");
  const pagination = usePagination();
  const { setPage } = pagination;

  useEffect(() => {
    const next = search.trim();
    if (next === keyword) return;
    const timer = window.setTimeout(() => {
      setKeyword(next);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [keyword, search, setPage]);

  return { ...pagination, search, setSearch, keyword };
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
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pending = false,
  label = "Phân trang",
}: {
  page: number;
  pageSize: number;
  total?: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pending?: boolean;
  label?: string;
}) {
  const lastPage = Math.max(1, Math.ceil((total ?? 0) / pageSize));
  const canNavigate = !pending && total !== undefined && page <= lastPage;

  useEffect(() => {
    if (!pending && total !== undefined && page > lastPage)
      onPageChange(lastPage);
  }, [lastPage, onPageChange, page, pending, total]);

  return (
    <nav className="list-pagination" aria-label={label}>
      <span className="list-pagination-summary" aria-live="polite">
        {pending
          ? "Đang tải kết quả…"
          : total === undefined
            ? `Trang ${page}`
            : `Trang ${Math.min(page, lastPage)} / ${lastPage} · ${total.toLocaleString("vi-VN")} kết quả`}
      </span>
      <div className="list-pagination-controls">
        <label className="list-page-size">
          Dòng mỗi trang
          <select
            aria-label="Số dòng mỗi trang"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
          >
            {pageSizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <div className="list-pagination-buttons">
          <Button
            variant="outline"
            aria-label="Trước"
            disabled={!canNavigate || page === 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span className="list-pagination-button-label">Trước</span>
          </Button>
          <Button
            variant="outline"
            aria-label="Sau"
            disabled={!canNavigate || page >= lastPage}
            onClick={() => onPageChange(page + 1)}
          >
            <span className="list-pagination-button-label">Sau</span>
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
