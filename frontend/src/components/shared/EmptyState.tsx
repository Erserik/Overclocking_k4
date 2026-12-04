import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon: LucideIcon;
  /**
   * Классы кружка с иконкой (фон + текст). Для «хорошей» пустоты берём
   * `statusMeta(<код>).chip` — тот же цвет, что у очереди; для нейтральной
   * (ничего не найдено) оставляем `bg-muted`.
   */
  iconClass?: string;
  /** Главная строка: ЧТО произошло, человеческим языком («Все заказы оплачены»). */
  title: string;
  /** Вторая строка: почему пусто / что делать дальше. */
  hint?: string;
  /** Действие (кнопка «Повторить», «Сбросить фильтры»). */
  children?: ReactNode;
  className?: string;
};

/**
 * Пустое состояние списка/очереди: иконка + осмысленная фраза.
 *
 * Пустая очередь — это чаще всего ХОРОШАЯ новость («всё оплачено», «нечего
 * принимать»), а не ошибка. Сухое «Заявок нет» этого не сообщает и выглядит
 * как сбой загрузки.
 */
export default function EmptyState({
  icon: Icon,
  iconClass = "bg-muted text-muted-foreground",
  title,
  hint,
  children,
  className = "",
}: EmptyStateProps) {
  return (
    // cn/twMerge — чтобы className вызывающего (напр. другой py-*) действительно
    // перебивал значение по умолчанию, а не зависел от порядка правил в CSS.
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className,
      )}
    >
      <div className={cn("flex size-14 items-center justify-center rounded-2xl", iconClass)}>
        <Icon className="size-7" />
      </div>
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      {children}
    </div>
  );
}
