import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import Sortable from 'sortablejs';

/**
 * Drag-to-reorder on a <ul>. SortableJS moves DOM nodes while dragging; on drop we
 * put the node back where it was and report (from, to), so Preact stays in charge of
 * the DOM and re-renders from the new sort keys.
 */
export function useSortable(
  ref: RefObject<HTMLElement | null>,
  onMove: (from: number, to: number) => void,
  enabled = true,
) {
  const cb = useRef(onMove);
  cb.current = onMove;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const s = Sortable.create(el, {
      handle: '.drag-handle',
      animation: 150,
      forceFallback: true, // consistent touch dragging on iOS/Android
      fallbackTolerance: 3,
      scroll: true,
      bubbleScroll: true,
      ghostClass: 'drag-ghost',
      chosenClass: 'drag-chosen',
      onEnd(evt) {
        const { item, from, oldIndex, newIndex } = evt;
        if (oldIndex == null || newIndex == null || oldIndex === newIndex) return;
        // Undo Sortable's DOM move; Preact will render the real new order.
        from.removeChild(item);
        from.insertBefore(item, from.children[oldIndex] ?? null);
        cb.current(oldIndex, newIndex);
      },
    });
    return () => s.destroy();
  }, [ref, enabled]);
}
