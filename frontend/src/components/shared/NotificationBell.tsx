// Колокольчик: вид и поведение — из UI-кита AsiaPan (счётчик, звук, «Прочитать всё», пустое состояние),
// данные — лента событий склада из lib/notifications.

import {
  Bell, BellOff, CheckCheck, ChevronRight, CircleAlert, PackageCheck, PackagePlus, RotateCcw, TriangleAlert, Undo2,
  Volume2, VolumeX, type LucideIcon,
} from "lucide-react"
import { useState } from "react"

import EmptyState from "@/components/shared/EmptyState"
import NotificationSoundDialog from "@/components/shared/NotificationSoundDialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { managerIndex } from "@/lib/manager"
import { useNotifications, type AppNotification, type NotifKind } from "@/lib/notifications"
import { getNotifSound, isNotifMuted, NOTIF_SOUNDS, playBeep, setNotifMuted } from "@/lib/sound"
import { cn } from "@/lib/utils"

const STYLE: Record<NotifKind, { Icon: LucideIcon; chip: string; accent: string }> = {
  reserve: { Icon: PackagePlus, chip: "bg-status-reserved/20 text-warning-ink", accent: "border-l-status-reserved" },
  issue: { Icon: PackageCheck, chip: "bg-status-issued/15 text-success-ink", accent: "border-l-status-issued" },
  cancel: { Icon: Undo2, chip: "bg-muted text-muted-foreground", accent: "border-l-status-cancelled" },
  reject: { Icon: CircleAlert, chip: "bg-destructive/12 text-destructive", accent: "border-l-destructive" },
  reset: { Icon: RotateCcw, chip: "bg-info/12 text-info", accent: "border-l-info" },
  out: { Icon: TriangleAlert, chip: "bg-status-reserved/25 text-warning-ink", accent: "border-l-warning" },
  oversold: { Icon: TriangleAlert, chip: "bg-destructive/15 text-destructive", accent: "border-l-destructive" },
}

export function notifStyle(kind: NotifKind) {
  return STYLE[kind] ?? STYLE.reset
}

function timeAgo(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

export default function NotificationBell({ className, tone = "sidebar" }: { className?: string; tone?: "sidebar" | "plain" }) {
  const [open, setOpen] = useState(false)
  const { items, unread, markRead, markAllRead } = useNotifications()
  const [muted, setMuted] = useState(isNotifMuted())
  const [soundOpen, setSoundOpen] = useState(false)
  const soundMeta = NOTIF_SOUNDS.find((x) => x.id === getNotifSound())
  const changeMuted = (m: boolean) => {
    setMuted(m)
    setNotifMuted(m)
  }

  function onItemClick(n: AppNotification) {
    if (!n.read) markRead(n.id)
    if (n.link) {
      setOpen(false)
      window.location.hash = n.link.slice(1)
    }
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "relative rounded-lg p-2 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              tone === "sidebar"
                ? "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
              className,
            )}
            aria-label={unread ? `Уведомления: непрочитанных ${unread}` : "Уведомления"}
          >
            <Bell className="size-5" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground ring-2 ring-sidebar">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" side="bottom" sideOffset={8} collisionPadding={16} className="w-80 p-0 shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-semibold">Уведомления</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const m = !muted
                  changeMuted(m)
                  if (!m) playBeep()
                }}
                className="text-muted-foreground hover:text-foreground"
                title={muted ? "Включить звук уведомлений (прозвучит пробный сигнал)" : "Выключить звук уведомлений"}
                aria-label={muted ? "Включить звук" : "Выключить звук"}
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <CheckCheck className="size-3.5" />
                  Прочитать всё
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              setSoundOpen(true)
            }}
            className="flex w-full items-center gap-2 border-b border-border px-3 py-1.5 text-left text-xs hover:bg-muted/50"
            title="Выбрать звук и громкость"
          >
            <span className="text-muted-foreground">Звук</span>
            <span className="font-medium">{muted ? "выключен" : `${soundMeta?.emoji ?? ""} ${soundMeta?.label ?? ""}`}</span>
            <ChevronRight className="ml-auto size-3.5 text-muted-foreground" />
          </button>
          <div className="max-h-[min(60vh,420px)] overflow-y-auto">
            {items.length === 0 && (
              <EmptyState
                icon={BellOff}
                title="Уведомлений нет"
                hint="Здесь появятся действия второго менеджера и предупреждения склада."
                className="gap-2 px-4 py-8"
              />
            )}
            {items.map((n) => {
              const style = notifStyle(n.kind)
              const Icon = style.Icon
              const m = managerIndex(n.session)
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onItemClick(n)}
                  className={cn(
                    "flex w-full items-start gap-2.5 border-b border-l-4 border-border border-l-transparent px-3 py-2.5 text-left transition-colors hover:bg-muted/60",
                    !n.read && cn("bg-muted/40", style.accent),
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                      n.read ? "bg-muted text-muted-foreground/60" : style.chip,
                    )}
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={cn("text-sm", !n.read ? "font-semibold" : "font-medium")}>{n.title}</span>
                    {n.message && <span className="text-xs text-muted-foreground">{n.message}</span>}
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground/70">
                      {m && <span aria-hidden className={cn("size-1.5 rounded-full", m === 1 ? "bg-manager-1" : "bg-manager-2")} />}
                      {timeAgo(n.at)}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
      <NotificationSoundDialog open={soundOpen} onOpenChange={setSoundOpen} muted={muted} onMutedChange={changeMuted} />
    </>
  )
}
