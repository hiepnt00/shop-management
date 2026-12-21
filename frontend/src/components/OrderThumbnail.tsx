import { useId, useRef, useState } from "react";
import { ImageOff } from "lucide-react";

export function OrderThumbnail({
  src,
  label,
}: {
  src?: string;
  label: string;
}) {
  const [failed, setFailed] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  if (!src || failed)
    return (
      <span
        className="order-image-placeholder"
        role="img"
        aria-label={"Chưa có ảnh · " + label}
      >
        <ImageOff size={18} aria-hidden="true" />
      </span>
    );

  function show() {
    const box = preview.current;
    const anchor = button.current?.getBoundingClientRect();
    if (!box || !anchor) return;
    box.showPopover();
    const { width, height } = box.getBoundingClientRect();
    let left = anchor.right;
    let top = Math.min(anchor.top, window.innerHeight - height);
    if (left + width > window.innerWidth) {
      left = anchor.left - width;
      if (left < 0) {
        left = Math.min(anchor.left, window.innerWidth - width);
        top =
          anchor.bottom + height <= window.innerHeight
            ? anchor.bottom
            : Math.max(0, anchor.top - height);
      }
    }
    box.style.left = Math.max(0, left) + "px";
    box.style.top = top + "px";
  }

  return (
    <div
      className="order-image"
      onPointerLeave={(event) => {
        if (
          event.pointerType === "mouse" &&
          !button.current?.matches(":focus-visible")
        )
          preview.current?.hidePopover();
      }}
    >
      <button
        ref={button}
        type="button"
        className="order-thumbnail"
        aria-label={"Xem ảnh lớn · " + label}
        aria-controls={id}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") show();
        }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) show();
        }}
        onClick={show}
        onBlur={() => preview.current?.hidePopover()}
      >
        <img src={src} alt={label} onError={() => setFailed(true)} />
      </button>
      <div ref={preview} id={id} popover="auto" className="order-image-preview">
        <img src={src} alt={label} />
      </div>
    </div>
  );
}
