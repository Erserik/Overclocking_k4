import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SectionCardProps = {
  /** Название блока. Рисуется капителью — тем же, что заголовки секций заказа. */
  title: ReactNode;
  /** Вторая строка: что именно показывает блок и как его читать. */
  hint?: ReactNode;
  /** Иконка слева от заголовка (в приглушённой плитке). */
  icon?: LucideIcon;
  /** Правая часть шапки: легенда, итог, кнопка. */
  action?: ReactNode;
  /**
   * `true` — тело без внутренних отступов и шапка на отдельной полосе с
   * разделителем. Так рисуем списки и таблицы во всю ширину карточки.
   */
  flush?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Метка блока для правил печати и отладки (`data-slot`). */
  dataSlot?: string;
};

/**
 * Карточка-секция обзорных экранов: `rounded-xl border bg-card shadow-sm`,
 * заголовок мелкими капителями, под ним пояснение.
 *
 * Тот же вид, что у карточек-реквизитов в заказе (`QuoteDetailPage.Card`) —
 * аналитика, уведомления, логи и настройки должны читаться одним материалом.
 */
export default function SectionCard({
  title,
  hint,
  icon: Icon,
  action,
  flush = false,
  children,
  className,
  bodyClassName,
  dataSlot,
}: SectionCardProps) {
  const header = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
        flush ? "border-border border-b px-5 py-3.5" : "mb-4",
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && (
          <div className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
            <Icon className="size-4" />
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-muted-foreground text-[13px] leading-tight font-semibold tracking-wider uppercase">
            {title}
          </h2>
          {hint && <p className="text-muted-foreground/80 mt-0.5 text-xs">{hint}</p>}
        </div>
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );

  return (
    <div
      data-slot={dataSlot}
      className={cn(
        "border-border bg-card rounded-xl border shadow-sm",
        flush ? "overflow-hidden" : "p-5",
        className,
      )}
    >
      {header}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}
