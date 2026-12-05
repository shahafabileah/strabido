import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';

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

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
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
