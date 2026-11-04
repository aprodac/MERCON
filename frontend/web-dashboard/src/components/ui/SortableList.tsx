/**
 * A short list whose rows are dragged by a grip to reorder them — the route stops in Create /
 * Edit trip and a quotation's via stops (TestFlight 31 Oct: "dragging … some stop", like Google
 * Maps). Built on @dnd-kit (already a dependency). Mouse, touch and keyboard (focus the grip,
 * Space, arrows, Space) all work.
 */
import React from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

export { arrayMove };

export interface SortHandle {
  /** Spread on the grip element. */
  handleProps: Record<string, unknown>;
  dragging: boolean;
}

export function SortableList<T>({ items, idOf, onMove, renderItem, layout = 'list', className, canDrag }: {
  items: T[];
  idOf: (item: T, index: number) => string;
  onMove: (from: number, to: number) => void;
  renderItem: (item: T, index: number, handle: SortHandle) => React.ReactNode;
  /** 'grid' for rows laid out in columns. */
  layout?: 'list' | 'grid';
  className?: string;
  /** A row that can't be moved (e.g. a stop the driver reached). */
  canDrag?: (item: T, index: number) => boolean;
}) {
  const sensors = useSensors(
    // A small move first, so clicks inside the row (inputs, buttons) still work.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map((it, i) => idOf(it, i));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = ids.indexOf(String(e.active.id));
    const to = ids.indexOf(String(e.over.id));
    if (from >= 0 && to >= 0) onMove(from, to);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy}>
        <div className={className}>
          {items.map((it, i) => (
            <SortableRow key={ids[i]} id={ids[i]} disabled={canDrag ? !canDrag(it, i) : false}>
              {(handle) => renderItem(it, i, handle)}
            </SortableRow>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({ id, disabled, children }: { id: string; disabled: boolean; children: (h: SortHandle) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled });
  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined,
    transition,
    position: 'relative',
    zIndex: isDragging ? 20 : undefined,
  };
  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && 'opacity-90 shadow-lg rounded-lg')}>
      {children({ handleProps: disabled ? {} : { ...attributes, ...listeners }, dragging: isDragging })}
    </div>
  );
}

/** The grip a row is held by. */
export function DragGrip({ handle, disabled, label = 'Drag to reorder' }: { handle: SortHandle; disabled?: boolean; label?: string }) {
  if (disabled) return <span className="w-5 shrink-0" />;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...handle.handleProps}
      className={cn(
        'shrink-0 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 touch-none',
        handle.dragging ? 'cursor-grabbing text-slate-700' : 'cursor-grab',
      )}
    >
      <GripVertical className="w-4 h-4" />
    </button>
  );
}
