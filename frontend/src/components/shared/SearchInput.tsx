import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Крупный rounded-2xl инпут поиска: иконка слева, крестик-очистка справа
 * (виден только при непустом value). Общий паттерн для списков (общий стиль). */
export default function SearchInput({
  value,
  onChange,
  placeholder,
  className,
  size = "default",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** "sm" — тонкий вариант для шапок (полноэкранная таблица). */
  size?: "default" | "sm";
}) {
  const sm = size === "sm";
  return (
    <div className={cn("relative w-full", className)}>
      <Search className={cn("text-muted-foreground pointer-events-none absolute top-1/2 -translate-y-1/2",
                             sm ? "left-3 size-4" : "left-4 size-5")} />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn("bg-card border-input placeholder:text-muted-foreground focus:border-primary w-full border pr-10 text-sm transition-all outline-none focus:ring-4 focus:ring-primary/10",
                      sm ? "h-9 rounded-xl pl-9" : "rounded-2xl py-3 pl-12 shadow-sm")}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="text-muted-foreground hover:bg-muted hover:text-foreground absolute top-1/2 right-3 flex size-6 -translate-y-1/2 items-center justify-center rounded-full transition-colors"
          aria-label="Очистить поиск"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
