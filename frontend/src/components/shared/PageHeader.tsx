import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode; // действия справа
};

/** Заголовок страницы: без фонового банда, внутри контента. */
export default function PageHeader({ title, subtitle, children }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1.5">
        <h1 className="text-[1.7rem] font-bold leading-none tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle != null && (
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {/* flex-wrap: справа теперь бывают не только кнопки, но и несколько
          плашек-итогов — на узком экране они должны переноситься, а не
          выдавливать заголовок. */}
      {/* ml-auto: и перенесённые под заголовок кнопки стоят справа (владелец 2026-10-27). */}
      {children != null && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}
