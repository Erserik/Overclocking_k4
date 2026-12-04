import { useState } from "react";
import { Check, Play, Volume2, VolumeX } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  getNotifSound, getNotifVolume, NOTIF_SOUNDS, playBeep, setNotifSound, setNotifVolume,
  type NotifSound,
} from "@/lib/sound";
import { cn } from "@/lib/utils";

/**
 * Окно «Звук уведомлений» (владелец 2026-10-12: «ещё разных добавим и сделай
 * кастомную модалку» вместо системного списка). Плитка — сразу слушать и
 * выбрать; громкость и выключатель — здесь же. Всё хранится в браузере
 * человека: у каждого сотрудника свой звук.
 */
export default function NotificationSoundDialog({ open, onOpenChange, muted, onMutedChange }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
}) {
  const [sound, setSound] = useState<NotifSound>(getNotifSound);
  const [volume, setVolume] = useState<number>(getNotifVolume);

  const pick = (id: NotifSound) => {
    setSound(id);
    setNotifSound(id);
    if (muted) onMutedChange(false);
    playBeep(id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>Звук уведомлений</DialogTitle>
          <DialogDescription>
            Нажмите на звук — он сразу прозвучит и станет звуком уведомлений. Настройка только для вашего браузера.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-muted/30 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
            <Switch checked={!muted} onCheckedChange={(on) => { onMutedChange(!on); if (on) playBeep(sound); }} />
            {muted ? "Звук выключен" : "Звук включён"}
          </label>
          <div className={cn("flex min-w-[220px] flex-1 items-center gap-3", muted && "opacity-50")}>
            {volume === 0 ? <VolumeX className="size-4 shrink-0 text-muted-foreground" />
              : <Volume2 className="size-4 shrink-0 text-muted-foreground" />}
            <Slider
              value={[volume]} min={0} max={100} step={5} disabled={muted}
              onValueChange={([v]) => { setVolume(v); setNotifVolume(v); }}
              onValueCommit={() => playBeep(sound)}
              className="flex-1"
            />
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{volume}%</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {NOTIF_SOUNDS.map((s) => {
            const active = s.id === sound;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => pick(s.id)}
                className={cn(
                  "group flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                  active ? "border-primary bg-primary/5 ring-1 ring-primary/40"
                    : "border-border bg-card hover:border-primary/40 hover:bg-muted/40",
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-lg">
                  {s.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{s.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{s.hint}</span>
                </span>
                {active ? (
                  <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                ) : (
                  <Play className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                )}
              </button>
            );
          })}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
