"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, GripVertical, RotateCcw } from "lucide-react";
import { useMenu, type Item } from "@/components/app/menu";
import { Button, cx, IconButton, TONE } from "@/components/ui";
import { IN_BAR, isUsual, moved } from "@/lib/nav.ts";
import { usePrefs } from "@/lib/prefs";

/** The menu's order: dragging, with the arrows, or from the keyboard. */
export default function Menu() {
  const { t, set } = usePrefs();
  const items = useMenu();
  const order = items.map((i) => i.view);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const move = (from: number, to: number) => set({ nav: moved(order, from, to) });
  const end = ({ active, over }: DragEndEvent) => over && move(order.findIndex((v) => v === active.id), order.findIndex((v) => v === over.id));
  return (
    <>
      <DndContext id="menu-order" sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
        <SortableContext items={order} strategy={verticalListSortingStrategy}>
          <ol className="mt-3 space-y-1.5">{items.map((item, at) => <Row key={item.view} item={item} at={at} last={at === items.length - 1} move={move} />)}</ol>
        </SortableContext>
      </DndContext>
      {!isUsual(order) && <Button size="sm" kind="outline" icon={RotateCcw} className="mt-3 animate-rise" onClick={() => set({ nav: undefined })}>{t("Volver al orden original", "Back to the original order")}</Button>}
    </>
  );
}

function Row({ item, at, last, move }: { item: Item; at: number; last: boolean; move: (from: number, to: number) => void }) {
  const { t } = usePrefs();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.view });
  const bar = at < IN_BAR;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cx("relative flex items-center gap-2.5 rounded-[18px] border border-line bg-surface py-1.5 pl-1 pr-1.5", isDragging && "z-10 shadow-lift")}>
      <IconButton ref={setActivatorNodeRef} icon={GripVertical} label={t(`Mover ${item.label} (espacio para agarrar, flechas para mover)`, `Move ${item.label} (space to pick up, arrows to move)`)} {...attributes} {...listeners} style={{ touchAction: "none" }} className="cursor-grab active:cursor-grabbing" />
      <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-xl max-[359px]:hidden", TONE[item.tone])}><item.icon className="h-[18px] w-[18px]" strokeWidth={1.9} /></span>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[15px] font-semibold leading-snug">{item.label}</b>
        <span className="block text-[12.5px] leading-snug text-muted md:hidden">{bar ? t("En la barra", "In the bar") : t("En «Más»", "Under “More”")}</span>
      </span>
      <IconButton icon={ChevronUp} label={t(`Subir ${item.label}`, `Move ${item.label} up`)} disabled={at === 0} onClick={() => move(at, at - 1)} />
      <IconButton icon={ChevronDown} label={t(`Bajar ${item.label}`, `Move ${item.label} down`)} disabled={last} onClick={() => move(at, at + 1)} />
    </li>
  );
}
