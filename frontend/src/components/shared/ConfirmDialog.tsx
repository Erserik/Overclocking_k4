import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type Props = {
  children?: ReactNode;
  title?: string;
  description?: string;
  confirmLabel?: string;
  /** Подпись кнопки отмены — для переведённых страниц (29.09.2026). */
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  // Управляемый режим (для открытия из меню/программно).
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Плитка с иконкой над заголовком. */
  icon?: LucideIcon;
};

export default function ConfirmDialog({
  children,
  title = "Подтверждение",
  description = "Вы уверены? Это действие нельзя отменить.",
  confirmLabel = "Удалить",
  cancelLabel = "Отмена",
  destructive = true,
  onConfirm,
  open,
  onOpenChange,
  icon: Icon,
}: Props) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {children && <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>}
      <AlertDialogContent>
        <AlertDialogHeader>
          {Icon && (
            <AlertDialogMedia
              className={`size-12 rounded-xl ${
                destructive ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"
              }`}
            >
              <Icon className="size-6" />
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className={destructive ? "bg-destructive text-white hover:bg-destructive/90" : ""}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
