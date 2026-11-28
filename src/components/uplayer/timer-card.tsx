"use client";

import { useEffect, useState } from "react";
import { Moon, Timer as TimerIcon } from "lucide-react";
import { usePlayer } from "@/lib/store/player";
import { useT } from "@/lib/i18n";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

const STOP_PRESETS = [15, 30, 60, 90];
const START_PRESETS = [15, 30, 60];
/** alarm default — user picks the exact time via the native HH:MM picker */
const DEFAULT_CLOCK = "07:30";

function fmt(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function fmtClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** next occurrence of "HH:MM": today if still ahead, otherwise tomorrow */
function nextOccurrence(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const d = new Date();
  d.setHours(h, min, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Sleep timer (stop playback) + alarm (start playback at HH:MM). Lives in the player store, works globally. */
export function TimerCard({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const sleepStopAt = usePlayer((s) => s.sleepStopAt);
  const sleepStartAt = usePlayer((s) => s.sleepStartAt);
  const setSleepStop = usePlayer((s) => s.setSleepStop);
  const setSleepStopAt = usePlayer((s) => s.setSleepStopAt);
  const setSleepStart = usePlayer((s) => s.setSleepStart);
  const setSleepStartAt = usePlayer((s) => s.setSleepStartAt);
  const [now, setNow] = useState(() => Date.now());
  const [clock, setClock] = useState(DEFAULT_CLOCK);
  const [stopClock, setStopClock] = useState("");

  const anyTimer = Boolean(sleepStopAt || sleepStartAt);
  useEffect(() => {
    if (!anyTimer) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyTimer]);

  const applyClock = (value: string) => {
    setClock(value);
    if (!value) return;
    const ts = nextOccurrence(value);
    if (ts) {
      haptic("light");
      setSleepStartAt(ts);
    }
  };

  /** stop playback at the picked wall-clock time (HH:MM) */
  const applyStopClock = (value: string) => {
    setStopClock(value);
    if (!value) return;
    const ts = nextOccurrence(value);
    if (ts) {
      haptic("light");
      setSleepStopAt(ts);
    }
  };

  return (
    <div
      className={cn(
        "rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4",
        compact && "p-3"
      )}
      aria-label={t("timer_title")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <TimerIcon className="h-4 w-4 text-violet-300" />
        <p className="text-[13.5px] font-semibold text-white">{t("timer_title")}</p>
        {sleepStopAt && sleepStopAt > now && (
          <span className="ml-auto flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-1 text-[11.5px] font-medium text-violet-200 tabular-nums">
            <Moon className="h-3 w-3" /> {t("timer_active_stop_at")} {fmtClock(sleepStopAt)} · {fmt(sleepStopAt - now)}
          </span>
        )}
        {sleepStartAt && sleepStartAt > now && (
          <span className={cn("flex items-center gap-1.5 rounded-full bg-blue-500/15 px-2.5 py-1 text-[11.5px] font-medium text-blue-200 tabular-nums", !sleepStopAt && "ml-auto")}>
            {t("timer_active_start_at")} {fmtClock(sleepStartAt)} · {fmt(sleepStartAt - now)}
          </span>
        )}
      </div>

      <div className="mt-3 space-y-2">
        <p className="text-[11.5px] uppercase tracking-wider text-white/35">{t("timer_stop_in")}</p>
        <div className="flex flex-wrap gap-1.5">
          {STOP_PRESETS.map((m) => (
            <PresetBtn
              key={`s${m}`}
              label={`${m} ${t("timer_min")}`}
              onClick={() => {
                haptic("light");
                setSleepStop(m);
              }}
            />
          ))}
          {sleepStopAt && <PresetBtn label={t("timer_off")} active onClick={() => { haptic("light"); setSleepStop(null); setStopClock(""); }} />}
        </div>

        <p className="pt-1 text-[11.5px] uppercase tracking-wider text-white/35">{t("timer_stop_at")}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* exact stop time — native HH:MM picker, works in Telegram and browsers */}
          <input
            type="time"
            value={stopClock}
            onChange={(e) => applyStopClock(e.target.value)}
            aria-label={t("timer_pick_stop_time")}
            className="h-8 rounded-full border border-violet-400/25 bg-violet-500/10 px-3 text-[12.5px] font-semibold text-white tabular-nums outline-none transition-colors [color-scheme:dark] focus:border-violet-400/60"
          />
        </div>

        <p className="pt-1 text-[11.5px] uppercase tracking-wider text-white/35">{t("timer_start_at")}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* exact alarm time — native HH:MM picker, works in Telegram and browsers */}
          <input
            type="time"
            value={clock}
            onChange={(e) => applyClock(e.target.value)}
            aria-label={t("timer_pick_time")}
            className="h-8 rounded-full border border-blue-400/25 bg-blue-500/10 px-3 text-[12.5px] font-semibold text-white tabular-nums outline-none transition-colors [color-scheme:dark] focus:border-blue-400/60"
          />
          {START_PRESETS.map((m) => (
            <PresetBtn
              key={`t${m}`}
              label={`+${m} ${t("timer_min")}`}
              onClick={() => {
                haptic("light");
                setSleepStart(m);
              }}
            />
          ))}
          {sleepStartAt && <PresetBtn label={t("timer_off")} active onClick={() => { haptic("light"); setSleepStartAt(null); }} />}
        </div>
      </div>
    </div>
  );
}

function PresetBtn({ label, onClick, active = false }: { label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "h-8 rounded-full px-3 text-[12.5px] font-medium transition-colors",
        active
          ? "bg-white text-black"
          : "border border-white/10 bg-white/[0.04] text-white/55 hover:text-white/85"
      )}
    >
      {label}
    </button>
  );
}
