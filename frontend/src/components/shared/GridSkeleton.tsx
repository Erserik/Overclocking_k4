import type { CSSProperties } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Скелетон-строки для div-грида `GridTable` — вместо текста «Загрузка…».
 *
 * ВАЖНО: `TableSkeleton` сюда НЕ подходит — он рендерит `<tr>/<td>`, а GridTable
 * состоит из `div`-ов. Внутри грида такая разметка невалидна и раскладка едет.
 * Поэтому два разных скелетона: `TableSkeleton` — для настоящих `<table>`,
 * этот — для гридов.
 *
 * `cols` — та же COLS-константа, что у GridHeader/GridRow страницы, чтобы
 * плейсхолдеры стояли ровно по колонкам и список не «прыгал» после загрузки.
 * Длина `widths` = число колонок.
 */
export default function GridSkeleton({
  cols,
  widths,
  rows = 5,
  style,
}: {
  cols: string;
  widths: string[];
  rows?: number;
  style?: CSSProperties;
}) {
  return (
    <div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          style={style}
          className={`${cols} border-b border-border/60 px-5 py-3 last:border-b-0`}
        >
          {widths.map((w, j) => (
            <Skeleton key={j} className={cn("h-4", w)} />
          ))}
        </div>
      ))}
    </div>
  );
}
