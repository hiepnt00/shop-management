import { useRef, useState } from "react";
import { ImageOff, X } from "lucide-react";
import { Modal } from "./Modal";

export function ProductThumbnail({
  src,
  label,
}: {
  src?: string;
  label: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const [fullImage, setFullImage] = useState(false);
  const preview = useRef<HTMLDivElement>(null);

  if (!src || failedSrc === src)
    return (
      <span
        className="product-thumbnail image-placeholder"
        role="img"
        aria-label={"Chưa có ảnh · " + label}
      >
        <ImageOff size={18} aria-hidden="true" />
      </span>
    );

  function showPreview(anchor: DOMRect) {
    const popup = preview.current;
    if (!popup?.showPopover) return;
    popup.showPopover();
    const { width, height } = popup.getBoundingClientRect();
    const gap = 8;
    const right = anchor.right + gap;
    const left = anchor.left - width - gap;
    const across = right + width + gap <= innerWidth ? right : left;
    const clamp = (value: number, limit: number) =>
      Math.max(gap, Math.min(value, limit - gap));
    popup.style.left =
      clamp(across >= gap ? across : anchor.left, innerWidth - width) + "px";
    popup.style.top =
      clamp(
        across >= gap ? anchor.top : anchor.bottom + gap,
        innerHeight - height,
      ) + "px";
  }

  return (
    <>
      <button
        type="button"
        className="product-thumbnail"
        aria-label={"Xem ảnh lớn · " + label}
        aria-haspopup="dialog"
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse")
            showPreview(event.currentTarget.getBoundingClientRect());
        }}
        onPointerLeave={() => preview.current?.hidePopover?.()}
        onClick={() => {
          preview.current?.hidePopover?.();
          setFullImage(true);
        }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          onError={() => setFailedSrc(src)}
        />
      </button>
      <div
        ref={preview}
        {...{ popover: "auto" }}
        className="image-hover-preview"
        aria-hidden="true"
      >
        <img src={src} alt="" />
      </div>
      {fullImage && (
        <Modal
          className="image-lightbox"
          label={"Ảnh sản phẩm · " + label}
          onClose={() => setFullImage(false)}
        >
          <button
            type="button"
            className="lightbox-close"
            aria-label="Đóng ảnh"
            onClick={() => setFullImage(false)}
          >
            <X size={22} />
          </button>
          <img src={src} alt={label} />
        </Modal>
      )}
    </>
  );
}
