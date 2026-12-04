// Звук уведомлений: синтез в браузере через WebAudio — без файлов. Выбор звука, громкость и «без звука»
// хранятся в браузере. Код — из UI-кита команды (AsiaPan), без привязки к их уведомлениям.

const MUTE_KEY = "reserve:notif-muted";

export function isNotifMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}
export function setNotifMuted(muted: boolean) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* приватный режим */
  }
}

/** Один аудиоконтекст на вкладку. Браузеры (Safari особенно) не дают звуку
 *  играть, пока на странице не было клика/клавиши: раньше каждый сигнал
 *  создавал новый контекст «в тишине», и ошибка молча проглатывалась
 *  (владелец 2026-10-12: «звук от уведомлений вообще работает?»). Поэтому
 *  контекст создаём и «будим» на первом же действии пользователя. */
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

if (typeof window !== "undefined") {
  const unlock = () => {
    getCtx();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

// ─── Звуки уведомлений ───────────────
// Синтезируем в браузере — без файлов. Выбор хранится в браузере человека.

export type NotifSound =
  | "marimba" | "chime" | "drop" | "classic" | "coin" | "doorbell" | "harp" | "bubbles"
  | "xylophone" | "magic" | "space" | "bird" | "gong";
export const NOTIF_SOUNDS: { id: NotifSound; label: string; hint: string; emoji: string }[] = [
  { id: "marimba", label: "Маримба", hint: "три мягкие ноты вверх", emoji: "🎵" },
  { id: "chime", label: "Колокольчик", hint: "звонкое «дзинь-дзинь»", emoji: "🔔" },
  { id: "drop", label: "Капля", hint: "короткий «бульк»", emoji: "💧" },
  { id: "coin", label: "Монетка", hint: "как в игре — «дзынь!»", emoji: "🪙" },
  { id: "doorbell", label: "Дверной звонок", hint: "«динь-дон»", emoji: "🚪" },
  { id: "harp", label: "Арфа", hint: "переливы вверх", emoji: "🪕" },
  { id: "bubbles", label: "Пузырьки", hint: "весёлое «буль-буль-буль»", emoji: "🫧" },
  { id: "xylophone", label: "Ксилофон", hint: "бодрая мелодия", emoji: "🎶" },
  { id: "magic", label: "Волшебство", hint: "искристый перелив", emoji: "✨" },
  { id: "space", label: "Космос", hint: "плавный «вжух»", emoji: "🚀" },
  { id: "bird", label: "Птичка", hint: "короткая трель", emoji: "🐦" },
  { id: "gong", label: "Гонг", hint: "низкий, долгий", emoji: "🥁" },
  { id: "classic", label: "Классика", hint: "простой двойной сигнал", emoji: "📟" },
];
const SOUND_KEY = "reserve:notif-sound";
const VOLUME_KEY = "reserve:notif-volume";

/** Громкость 0..100 (по умолчанию 80). */
export function getNotifVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(v) && localStorage.getItem(VOLUME_KEY) !== null ? Math.min(100, Math.max(0, v)) : 80;
  } catch {
    return 80;
  }
}
export function setNotifVolume(v: number) {
  try { localStorage.setItem(VOLUME_KEY, String(Math.round(v))); } catch { /* приватный режим */ }
}

export function getNotifSound(): NotifSound {
  try {
    const v = localStorage.getItem(SOUND_KEY);
    return NOTIF_SOUNDS.some((s) => s.id === v) ? (v as NotifSound) : "marimba";
  } catch {
    return "marimba";
  }
}
export function setNotifSound(id: NotifSound) {
  try { localStorage.setItem(SOUND_KEY, id); } catch { /* приватный режим */ }
}

/** Нота: осциллятор с мягкой атакой и экспоненциальным затуханием. */
function tone(ctx: AudioContext, out: AudioNode, freq: number, start: number, dur: number,
              peak: number, type: OscillatorType = "sine") {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak, start + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(out);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

const PLAYERS: Record<NotifSound, (ctx: AudioContext, out: AudioNode, t: number) => void> = {
  // Три мягкие ноты вверх (до–ми–соль), деревянный «тук» маримбы: основной тон
  // + тихий обертон ×4, короткое затухание.
  marimba: (ctx, out, t) => {
    [1046.5, 1318.5, 1568].forEach((f, i) => {
      const s = t + i * 0.09;
      tone(ctx, out, f, s, 0.45, 0.32, "sine");
      tone(ctx, out, f * 4, s, 0.08, 0.05, "sine");
    });
  },
  // «Дзинь-дзинь»: две ноты колокольчика с неровными обертонами и долгим хвостом.
  chime: (ctx, out, t) => {
    [[1318.5, 0], [1760, 0.16]].forEach(([f, d]) => {
      tone(ctx, out, f, t + d, 1.3, 0.22);
      tone(ctx, out, f * 2.76, t + d, 0.5, 0.06);
      tone(ctx, out, f * 5.4, t + d, 0.2, 0.025);
    });
  },
  // «Бульк»: быстрый спад частоты, как капля, и капля-эхо потише.
  drop: (ctx, out, t) => {
    [[0, 0.32], [0.14, 0.14]].forEach(([d, peak]) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const s = t + d;
      osc.type = "sine";
      osc.frequency.setValueAtTime(1500, s);
      osc.frequency.exponentialRampToValueAtTime(520, s + 0.12);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(peak, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.22);
      osc.connect(g);
      g.connect(out);
      osc.start(s);
      osc.stop(s + 0.25);
    });
  },
  // «Дзынь!» монетки: две быстрые квадратные ноты си→ми.
  coin: (ctx, out, t) => {
    tone(ctx, out, 987.8, t, 0.08, 0.12, "square");
    tone(ctx, out, 1318.5, t + 0.075, 0.42, 0.12, "square");
  },
  // «Динь-дон»: соль → ми, мягкий звонок с обертоном.
  doorbell: (ctx, out, t) => {
    [[784, 0], [659.3, 0.42]].forEach(([f, d]) => {
      tone(ctx, out, f, t + d, 1.1, 0.3);
      tone(ctx, out, f * 2, t + d, 0.6, 0.06);
    });
  },
  // Арфа: быстрое арпеджио вверх по мажорному аккорду, ноты звенят и тают.
  harp: (ctx, out, t) => {
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach((f, i) => {
      tone(ctx, out, f, t + i * 0.055, 0.9, 0.16, "triangle");
    });
  },
  // Пузырьки: три «бульк» вверх, каждый — короткий взлёт частоты.
  bubbles: (ctx, out, t) => {
    [0, 0.11, 0.2].forEach((d, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const s = t + d;
      const base = 500 + i * 180;
      osc.type = "sine";
      osc.frequency.setValueAtTime(base, s);
      osc.frequency.exponentialRampToValueAtTime(base * 2.4, s + 0.09);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.28, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.12);
      osc.connect(g);
      g.connect(out);
      osc.start(s);
      osc.stop(s + 0.14);
    });
  },
  // Ксилофон: короткая мелодия ми-соль-до-ми, сухие удары.
  xylophone: (ctx, out, t) => {
    [[1318.5, 0], [1568, 0.1], [2093, 0.2], [2637, 0.34]].forEach(([f, d]) => {
      tone(ctx, out, f, t + d, 0.22, 0.26, "triangle");
      tone(ctx, out, f * 3, t + d, 0.05, 0.04);
    });
  },
  // Волшебство: быстрый искрящийся перелив сверху вниз и вверх.
  magic: (ctx, out, t) => {
    [2093, 2637, 3136, 2637, 3136, 3951, 4186].forEach((f, i) => {
      tone(ctx, out, f, t + i * 0.045, 0.35, 0.09);
    });
  },
  // Космос: плавный «вжух» вверх с вибрато.
  space: (ctx, out, t) => {
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(300, t);
    osc.frequency.exponentialRampToValueAtTime(1400, t + 0.55);
    lfo.frequency.value = 9;
    lfoGain.gain.value = 25;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    osc.connect(g);
    g.connect(out);
    osc.start(t); lfo.start(t);
    osc.stop(t + 0.8); lfo.stop(t + 0.8);
  },
  // Птичка: две короткие трели — частота быстро скачет вверх-вниз.
  bird: (ctx, out, t) => {
    [0, 0.26].forEach((d) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const s = t + d;
      osc.type = "sine";
      osc.frequency.setValueAtTime(2600, s);
      for (let k = 0; k < 4; k++) {
        osc.frequency.linearRampToValueAtTime(k % 2 ? 2600 : 3600, s + 0.03 * (k + 1));
      }
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.16, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.15);
      osc.connect(g);
      g.connect(out);
      osc.start(s);
      osc.stop(s + 0.17);
    });
  },
  // Гонг: низкий тон с неровными обертонами и долгим хвостом.
  gong: (ctx, out, t) => {
    [[110, 0.35, 2.4], [110 * 2.4, 0.12, 1.6], [110 * 3.9, 0.07, 1.1], [110 * 5.6, 0.04, 0.7]]
      .forEach(([f, peak, dur]) => tone(ctx, out, f, t, dur, peak));
  },
  // Прежний двухтоновый сигнал.
  classic: (ctx, out, t) => {
    tone(ctx, out, 880, t, 0.16, 0.3);
    tone(ctx, out, 1175, t + 0.15, 0.35, 0.3);
  },
};

/** Сыграть звук уведомления (по умолчанию — выбранный человеком). */
export function playBeep(sound?: NotifSound) {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const master = ctx.createGain();
    master.gain.value = (getNotifVolume() / 100) * 1.1;
    master.connect(ctx.destination);
    PLAYERS[sound ?? getNotifSound()](ctx, master, ctx.currentTime + 0.02);
  } catch {
    /* аудио недоступно — молча */
  }
}
