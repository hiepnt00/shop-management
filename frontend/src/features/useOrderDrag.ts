import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
} from "react";
import { columns, columnTarget, moveBefore } from "../lib/domain";
import type { Order, Status } from "../types";

const orderMime = "application/x-shop-order";
type DropSpot = { column: string; before: string | null };
type Session = Pick<Order, "id" | "status"> & {
  shippedAt?: string | null;
  pointer: number | null;
  height: number;
};

function spotAt(
  board: HTMLElement,
  element: Element | null,
  y: number,
): DropSpot | null {
  const lane = element?.closest<HTMLElement>("[data-column]");
  if (!lane || !board.contains(lane) || element?.closest(".order-date-filter"))
    return null;
  const column = lane.dataset.column!;
  const placeholder = element?.closest<HTMLElement>("[data-drop-before]");
  if (column === "NEW" && placeholder)
    return { column, before: placeholder.dataset.dropBefore || null };
  const next =
    column === "NEW" &&
    Array.from(
      lane.querySelectorAll<HTMLElement>("[data-order-id]:not(.dragging-away)"),
    ).find((card) => {
      const rect = card.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
  return { column, before: next ? next.dataset.orderId! : null };
}

export function useOrderDrag(
  orders: Order[],
  newIds: string[],
  busy: boolean,
  transition: (order: Order, status: Status) => void,
  reorder: (ids: string[]) => void,
) {
  const board = useRef<HTMLDivElement>(null);
  const active = useRef<Session | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [hover, setHover] = useState<DropSpot | null>(null);
  const finger = useRef({ x: 0, y: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const moved = useRef(false);

  function updateHover(spot: DropSpot | null) {
    setHover((prev) =>
      prev?.column === spot?.column && prev?.before === spot?.before
        ? prev
        : spot,
    );
  }
  function begin(o: Order, pointer: number | null, height: number) {
    active.current = {
      id: o.id,
      status: o.status,
      shippedAt: o.shipping.shippedAt,
      pointer,
      height,
    };
    setSession(active.current);
  }
  function clear() {
    active.current = null;
    setSession(null);
    updateHover(null);
  }
  function accepts(status: Status, key: string) {
    const column = columns.find((c) => c.key === key);
    return (
      !!column &&
      ((key === "NEW" && column.statuses.includes(status)) ||
        !!columnTarget(status, column))
    );
  }
  function canDrag(o: Order) {
    return !busy && columns.some((c) => accepts(o.status, c.key));
  }
  function finish(spot: DropSpot | null) {
    const source = active.current;
    clear();
    if (busy || !source || !spot) return;
    const order = orders.find(
      (o) => o.id === source.id && o.status === source.status,
    );
    const column = columns.find((c) => c.key === spot.column);
    if (!order || !column || order.shipping.shippedAt !== source.shippedAt)
      return;
    if (column.key === "NEW" && column.statuses.includes(order.status)) {
      const ids = moveBefore(newIds, order.id, spot.before);
      if (ids !== newIds) reorder(ids);
    } else {
      const status = columnTarget(order.status, column);
      if (status) transition(order, status);
    }
  }

  // The board scrolls horizontally; the page scrolls vertically for long lanes.
  useEffect(() => {
    if (!session || session.pointer === null) return;
    const timer = window.setInterval(() => {
      const el = board.current;
      if (!el || !active.current || !moved.current) return;
      const { x, y } = finger.current;
      const bounds = el.getBoundingClientRect();
      if (
        y < bounds.top ||
        y > bounds.bottom ||
        x < bounds.left ||
        x > bounds.right
      ) {
        updateHover(null);
        return;
      }
      const shift = x < bounds.left + 40 ? -12 : x > bounds.right - 40 ? 12 : 0;
      if (shift) el.scrollLeft += shift;
      const height = window.innerHeight;
      if (y < 40 && bounds.top < 0) {
        window.scrollBy(0, Math.max(-12, bounds.top));
      } else if (y > height - 40 && bounds.bottom > height) {
        window.scrollBy(0, Math.min(12, bounds.bottom - height));
      }
      updateHover(spotAt(el, document.elementFromPoint(x, y), y));
    }, 25);
    return () => window.clearInterval(timer);
  }, [session]);

  function nativeSpot(e: DragEvent) {
    if (
      !active.current ||
      active.current.pointer !== null ||
      !e.dataTransfer.types.includes(orderMime)
    )
      return null;
    return (
      board.current && spotAt(board.current, e.target as Element, e.clientY)
    );
  }

  return {
    boardProps: {
      ref: board,
      onDragOver(e: DragEvent) {
        const spot = nativeSpot(e);
        updateHover(spot);
        if (
          spot &&
          active.current &&
          !busy &&
          accepts(active.current.status, spot.column)
        ) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      },
      onDragLeave(e: DragEvent) {
        if (
          !e.currentTarget.contains(e.relatedTarget as Node | null) &&
          !e.currentTarget.contains(
            document.elementFromPoint(e.clientX, e.clientY),
          )
        )
          updateHover(null);
      },
      onDrop(e: DragEvent) {
        const spot = nativeSpot(e);
        if (
          !spot ||
          !active.current ||
          e.dataTransfer.getData(orderMime) !== active.current.id
        )
          return;
        e.preventDefault();
        finish(spot);
      },
    },
    laneClass(key: string) {
      if (!session || !accepts(session.status, key)) return "";
      return hover?.column === key ? " drop-active" : " drop-allowed";
    },
    cardClass(id: string, hasInsertion: boolean) {
      if (session?.id !== id) return "";
      return hasInsertion ? " dragging dragging-away" : " dragging";
    },
    insertion(key: string, visible: string[]) {
      if (!session || hover?.column !== key || !accepts(session.status, key))
        return null;
      if (key === "NEW") {
        if (!newIds.includes(session.id))
          return { before: null, height: session.height };
        const unchanged =
          moveBefore(newIds, session.id, hover.before) === newIds;
        return unchanged
          ? null
          : { before: hover.before, height: session.height };
      }
      // These columns keep the server's list order when an order changes status.
      const index = orders.findIndex((order) => order.id === session.id);
      const visibleIds = new Set(visible);
      const next = orders
        .slice(index + 1)
        .find((order) => visibleIds.has(order.id));
      return { before: next?.id ?? null, height: session.height };
    },
    canDrag,
    cardProps(o: Order) {
      return {
        draggable: canDrag(o),
        onDragStart(e: DragEvent<HTMLElement>) {
          if (!canDrag(o) || active.current?.pointer != null) {
            e.preventDefault();
            return;
          }
          begin(o, null, e.currentTarget.getBoundingClientRect().height);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(orderMime, o.id);
        },
        onDragEnd: clear,
      };
    },
    gripProps(o: Order) {
      return {
        onPointerDown(e: PointerEvent<HTMLElement>) {
          if (
            e.pointerType === "mouse" ||
            !e.isPrimary ||
            active.current ||
            busy
          )
            return;
          const card = e.currentTarget.closest("[data-order-id]");
          if (!card) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          finger.current = { x: e.clientX, y: e.clientY };
          origin.current = finger.current;
          moved.current = false;
          begin(o, e.pointerId, card.getBoundingClientRect().height);
        },
        onPointerMove(e: PointerEvent) {
          if (active.current?.pointer === e.pointerId) {
            finger.current = { x: e.clientX, y: e.clientY };
            if (
              Math.hypot(
                e.clientX - origin.current.x,
                e.clientY - origin.current.y,
              ) > 6
            )
              moved.current = true;
          }
        },
        onPointerUp(e: PointerEvent) {
          if (active.current?.pointer === e.pointerId && board.current)
            finish(
              moved.current
                ? spotAt(
                    board.current,
                    document.elementFromPoint(e.clientX, e.clientY),
                    e.clientY,
                  )
                : null,
            );
        },
        onLostPointerCapture(e: PointerEvent) {
          if (active.current?.pointer === e.pointerId) clear();
        },
        onPointerCancel(e: PointerEvent) {
          if (active.current?.pointer === e.pointerId) clear();
        },
      };
    },
  };
}
