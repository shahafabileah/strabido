import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

/** Bottom sheet on phones, centered panel on wider screens. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  // Close only when the press both starts and ends on the backdrop. A drag that
  // starts inside the sheet (e.g. selecting text) and ends outside it fires a
  // click on the backdrop, which shouldn't count.
  const pressedBackdrop = useRef(false);

  return (
    <div
      class="sheet-backdrop"
      onPointerDown={(e) => (pressedBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <div class="sheet" role="dialog" aria-label={title}>
        <div class="sheet-head">
          <h2>{title}</h2>
          <button class="primary small" onClick={onClose}>
            Done
          </button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}
