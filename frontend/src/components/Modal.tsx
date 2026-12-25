import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";

export function Modal({
  label,
  className,
  children,
  onClose,
  preventFileDrop = false,
  toastDialogId,
}: {
  label: string;
  className: string;
  children: ReactNode;
  onClose: () => void;
  preventFileDrop?: boolean;
  toastDialogId?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  function outside(event: PointerEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const rect = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX >= rect.right ||
      event.clientY < rect.top ||
      event.clientY >= rect.bottom
    );
  }

  return (
    <dialog
      ref={dialog}
      className={className}
      aria-label={label}
      data-toast-dialog-id={toastDialogId}
      onDragOver={(event) => {
        if (
          preventFileDrop &&
          !event.defaultPrevented &&
          event.dataTransfer.types.includes("Files")
        ) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "none";
        }
      }}
      onDrop={(event) => {
        if (preventFileDrop && event.dataTransfer.types.includes("Files"))
          event.preventDefault();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = outside(event);
      }}
      onPointerUp={(event) => {
        const dismiss = pressedOutside.current && outside(event);
        pressedOutside.current = false;
        if (dismiss) onClose();
      }}
      onPointerCancel={() => {
        pressedOutside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}
