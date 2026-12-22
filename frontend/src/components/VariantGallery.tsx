import { useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, Trash2, Upload } from "lucide-react";
import type { SkuImage } from "../types";
import { ProductThumbnail } from "./ProductThumbnail";
import "./variant-gallery.css";

type ImageContent = { existing: SkuImage } | { file: File };
export type GalleryImage = ImageContent & { position: number };

const positions = [1, 2, 3, 4, 5];
const imageTypes = new Map([
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);
const formats = [...new Set(imageTypes.values())].join(",");
const galleryDragType = "application/x-shop-gallery-image";

function normalizeImage(file: File) {
  const extension = file.name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? "";
  const expected = imageTypes.get(extension);
  if (!expected || (file.type && file.type !== expected)) return;
  return file.type
    ? file
    : new File([file], file.name, {
        type: expected,
        lastModified: file.lastModified,
      });
}

function Preview({ image, label }: { image: GalleryImage; label: string }) {
  const [url, setUrl] = useState<string>();
  const file = "file" in image ? image.file : undefined;
  useEffect(() => {
    if (!file) return;
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return (
    <ProductThumbnail
      src={"existing" in image ? image.existing.publicUrl : url}
      label={label}
    />
  );
}

export function VariantGallery({
  images,
  label,
  disabled,
  onChange,
}: {
  images: GalleryImage[];
  label: string;
  disabled: boolean;
  onChange: (images: GalleryImage[]) => void;
}) {
  const [error, setError] = useState("");
  const [filesOver, setFilesOver] = useState(false);
  const [dropSlot, setDropSlot] = useState<number>();
  const dragSource = useRef<number>();
  const sorted = [...images].sort((a, b) => a.position - b.position);
  const freeSlots = positions.length - sorted.length;

  function change(next: ImageContent[]) {
    if (disabled) return;
    setError("");
    onChange(next.map((image, index) => ({ ...image, position: index + 1 })));
  }

  function fill(position: number, selectedFile: File) {
    const files = prepareFiles([selectedFile]);
    if (!files) return;
    change(
      [
        ...sorted.filter((image) => image.position !== position),
        { position, file: files[0] },
      ].sort((a, b) => a.position - b.position),
    );
  }

  function prepareFiles(files: File[]) {
    const prepared = files.map(normalizeImage);
    if (prepared.every((file) => file !== undefined)) return prepared;
    setError("Hãy chọn ảnh định dạng JPEG, PNG hoặc WebP.");
  }

  function append(files: File[]) {
    if (disabled || !files.length) return;
    if (files.length > freeSlots) {
      setError(
        freeSlots
          ? `Còn ${freeSlots} ô trống. Hãy chọn ít ảnh hơn.`
          : "Bộ ảnh đã đủ 5 ảnh. Hãy xóa ảnh trước khi thêm.",
      );
      return;
    }
    const prepared = prepareFiles(files);
    if (prepared) change([...sorted, ...prepared.map((file) => ({ file }))]);
  }

  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= sorted.length) return;
    const next = [...sorted];
    const [image] = next.splice(from, 1);
    next.splice(to, 0, image);
    change(next);
  }

  function finishDrag() {
    dragSource.current = undefined;
    setDropSlot(undefined);
  }

  function acceptsInternalDrag(event: DragEvent) {
    return (
      !disabled &&
      dragSource.current !== undefined &&
      event.dataTransfer.types.includes(galleryDragType)
    );
  }

  function dropImage(event: DragEvent, position: number) {
    if (event.defaultPrevented || !acceptsInternalDrag(event)) return;
    event.preventDefault();
    const source = dragSource.current;
    finishDrag();
    if (source === position) return;
    const from = sorted.findIndex((image) => image.position === source);
    const to = sorted.findIndex((image) => image.position === position);
    if (to !== -1) {
      move(from, to);
    } else {
      const before = sorted.filter(
        (image) => image.position < position && image.position !== source,
      ).length;
      move(from, before);
    }
  }

  const fileInput = (position: number, replace: boolean) => (
    <input
      aria-label={(replace ? "Thay ảnh ở ô " : "Tải ảnh vào ô ") + position}
      type="file"
      accept={formats}
      onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) fill(position, file);
        event.target.value = "";
      }}
    />
  );
  return (
    <section
      className="variant-gallery"
      aria-label={"Ảnh · " + label}
      data-files-over={filesOver && !disabled ? "true" : undefined}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) {
          if (!event.defaultPrevented) setDropSlot(undefined);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        if (!disabled) setFilesOver(true);
      }}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        ) {
          return;
        }
        setFilesOver(false);
        setDropSlot(undefined);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setFilesOver(false);
        append(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="variant-gallery-head">
        <h4>
          Ảnh biến thể <span>{sorted.length}/5</span>
        </h4>
        <label className="gallery-import">
          <Upload size={15} aria-hidden="true" />
          Thêm ảnh
          <input
            aria-label="Thêm nhiều ảnh"
            type="file"
            accept={formats}
            multiple
            disabled={disabled || !freeSlots}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              append(files);
            }}
          />
        </label>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="slots">
        {positions.map((position) => {
          const index = sorted.findIndex(
            (image) => image.position === position,
          );
          const image = sorted[index];
          return (
            <div
              key={position}
              data-drop-target={
                dropSlot === position && !disabled ? "true" : undefined
              }
              onDragOver={(event) => {
                if (!acceptsInternalDrag(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                const isSource = position === dragSource.current;
                setDropSlot(isSource ? undefined : position);
              }}
              onDrop={(event) => dropImage(event, position)}
            >
              {image ? (
                <>
                  <div
                    className="slot slot-photo"
                    draggable={!disabled}
                    onDragStart={(event) => {
                      if (disabled) {
                        event.preventDefault();
                        return;
                      }
                      dragSource.current = position;
                      event.dataTransfer.setData(
                        galleryDragType,
                        String(position),
                      );
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={finishDrag}
                  >
                    <Preview
                      image={image}
                      label={label + " · Ảnh " + position}
                    />
                  </div>
                  <div className="image-actions">
                    <label className="image-replace" title="Thay ảnh">
                      <Upload size={13} aria-hidden="true" />
                      {fileInput(position, true)}
                    </label>
                    <button
                      type="button"
                      disabled={index === 0}
                      aria-label={"Dời ảnh " + position + " sang trái"}
                      onClick={() => move(index, index - 1)}
                    >
                      <ArrowLeft size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={"Xóa ảnh " + position}
                      onClick={() =>
                        change(
                          sorted.filter((entry) => entry.position !== position),
                        )
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={index === sorted.length - 1}
                      aria-label={"Dời ảnh " + position + " sang phải"}
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </>
              ) : (
                <label className="slot">
                  <ImagePlus size={20} aria-hidden="true" />
                  {fileInput(position, false)}
                </label>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
