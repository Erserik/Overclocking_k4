type HeaderStatProps = {
  /** Что считаем: «Ждут документов», «Ждут счёта» — без двоеточия, оно своё. */
  label: string;
  value: number | string;
  /** Класс точки-маркера. Берём тот же акцент, которым очередь уже покрашена
   *  на самой странице, — плашка и секция под ней должны читаться как одно. */
  dotClass?: string;
};

/**
 * Плашка-итог в шапке рабочего экрана: «Ждут документов: 4».
 *
 * Нужна, чтобы объём работы был виден до прокрутки: заголовки очередей ниже
 * показывают то же число, но их ещё надо доскроллить. Нулевые значения
 * рисовать не надо — решает вызывающий (плашка «Ждут счёта: 0» только шумит).
 */
export default function HeaderStat({ label, value, dotClass }: HeaderStatProps) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm shadow-sm">
      {dotClass && <span className={`size-2 shrink-0 rounded-full ${dotClass}`} />}
      <span className="text-muted-foreground">{label}:</span>
      <span className="font-bold tabular-nums text-foreground">{value}</span>
    </span>
  );
}
