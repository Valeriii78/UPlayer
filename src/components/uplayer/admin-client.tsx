"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, LogOut, Plus, Trash2, Upload } from "lucide-react";
import type { AdsConfig, AdSlotName, SupportTexts } from "@/lib/ads-config";

/**
 * Admin panel for the monetization inventory (/ads.config.json). Login with
 * the ADMIN_PASSWORD env; edits are committed to the repository through the
 * GitHub API, and Vercel rebuilds the site — no code edits needed.
 */

type SlotCreative = NonNullable<AdsConfig["slots"][AdSlotName]>[number];

const SLOTS: { id: AdSlotName; label: string; hint: string }[] = [
  { id: "home-feed", label: "Главная · лента", hint: "Карточка внутри ленты на главной" },
  { id: "home-bottom", label: "Главная · низ", hint: "Блок внизу главной страницы" },
  { id: "player", label: "Плеер", hint: "Под плеером на экране композиции" },
  { id: "library", label: "Библиотека", hint: "Вкладка «Библиотека» (пусто = скрыт)" },
  { id: "search", label: "Поиск", hint: "Вкладка «Поиск» (пусто = скрыт)" },
];

const LANGS: { id: "ru" | "uk" | "en"; label: string }[] = [
  { id: "ru", label: "Русский" },
  { id: "uk", label: "Українська" },
  { id: "en", label: "English" },
];

function Field({
  label,
  value,
  onChange,
  placeholder,
  wide,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  wide?: boolean;
}) {
  return (
    <label className={wide ? "sm:col-span-2" : ""}>
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-white/40">
        {label}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-[13px] text-white placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
      />
    </label>
  );
}

export function AdminClient() {
  const [phase, setPhase] = useState<"checking" | "login" | "edit">("checking");
  const [configured, setConfigured] = useState(true);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [config, setConfig] = useState<AdsConfig | null>(null);
  const [slot, setSlot] = useState<AdSlotName>("home-feed");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const loadConfig = useCallback(async () => {
    const r = await fetch("/api/admin/ads", { cache: "no-store" });
    if (r.status === 401) {
      setPhase("login");
      return;
    }
    const j = (await r.json()) as { config?: AdsConfig };
    if (j.config) {
      setConfig({
        slots: j.config.slots ?? {},
        support: j.config.support ?? { enabled: true, linkUrl: "/donate", texts: {} },
      });
      setPhase("edit");
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/admin/auth", { cache: "no-store" });
        const j = (await r.json()) as { configured?: boolean; authed?: boolean };
        setConfigured(j.configured !== false);
        if (j.authed) await loadConfig();
        else setPhase("login");
      } catch {
        setPhase("login");
      }
    })();
  }, [loadConfig]);

  const login = async () => {
    setLoginError("");
    const r = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const j = (await r.json()) as { ok?: boolean; error?: string };
    if (j.ok) {
      setPassword("");
      await loadConfig();
    } else {
      setLoginError(j.error ?? "Не удалось войти");
    }
  };

  const logout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setConfig(null);
    setPhase("login");
  };

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setMessage(null);
    try {
      const r = await fetch("/api/admin/ads", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string; note?: string };
      setMessage(
        j.ok
          ? { ok: true, text: j.note ?? "Сохранено. Vercel пересобирает сайт (~2 минуты)." }
          : { ok: false, text: j.error ?? "Не удалось сохранить" }
      );
    } catch {
      setMessage({ ok: false, text: "Сеть недоступна — попробуй ещё раз" });
    } finally {
      setSaving(false);
    }
  };

  const setSlotList = (id: AdSlotName, list: SlotCreative[]) =>
    setConfig((c) => (c ? { ...c, slots: { ...c.slots, [id]: list } } : c));

  const patchCreative = (index: number, patch: Partial<SlotCreative>) => {
    const list = [...(config?.slots?.[slot] ?? [])];
    list[index] = { ...list[index], ...patch };
    setSlotList(slot, list);
  };

  const moveCreative = (index: number, dir: -1 | 1) => {
    const list = [...(config?.slots?.[slot] ?? [])];
    const to = index + dir;
    if (to < 0 || to >= list.length) return;
    [list[index], list[to]] = [list[to], list[index]];
    setSlotList(slot, list);
  };

  const addCreative = () => {
    const list = [...(config?.slots?.[slot] ?? [])];
    if (list.length >= 8) return;
    list.push({
      kind: "image",
      title: "",
      text: "",
      cta: "Перейти",
      linkUrl: "https://",
      enabled: true,
    });
    setSlotList(slot, list);
  };

  const [uploading, setUploading] = useState<number | null>(null);

  /** Banner image → committed to /public/ads/ via GitHub → /ads/… URL. */
  const uploadImage = async (index: number, file: File) => {
    setUploading(index);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const j = (await r.json()) as { ok?: boolean; url?: string; error?: string };
      if (j.ok && j.url) {
        patchCreative(index, { imageUrl: j.url });
        setMessage({
          ok: true,
          text: "Картинка загружена в репозиторий — нажми «Сохранить и опубликовать».",
        });
      } else {
        setMessage({ ok: false, text: j.error ?? "Загрузка не удалась" });
      }
    } catch {
      setMessage({ ok: false, text: "Сеть недоступна — попробуй ещё раз" });
    } finally {
      setUploading(null);
    }
  };

  const patchSupportTexts = (lang: "ru" | "uk" | "en", patch: Partial<SupportTexts>) =>
    setConfig((c) =>
      c
        ? {
            ...c,
            support: {
              ...c.support,
              texts: { ...c.support.texts, [lang]: { ...c.support.texts?.[lang], ...patch } },
            },
          }
        : c
    );

  /* ---------------- render ---------------- */

  if (phase === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#0a0a0a] text-white/40">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (phase === "login") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#0a0a0a] px-4">
        <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.03] p-6">
          <h1 className="text-lg font-bold text-white">Админ-панель UPlayer</h1>
          <p className="mt-1 text-[12.5px] text-white/50">Редактирование блока монетизации</p>
          {!configured ? (
            <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[12.5px] text-amber-200">
              Пароль не настроен: задай переменную <b>ADMIN_PASSWORD</b> в окружении (Vercel → Settings →
              Environment Variables, или .env локально) и обнови сайт.
            </p>
          ) : (
            <>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void login()}
                placeholder="Пароль администратора"
                autoFocus
                className="mt-4 w-full rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2.5 text-[14px] text-white placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
              />
              {loginError && <p className="mt-2 text-[12.5px] text-rose-400">{loginError}</p>}
              <button
                type="button"
                onClick={() => void login()}
                className="mt-3 w-full rounded-lg bg-violet-600 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-violet-500"
              >
                Войти
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (!config) return null;
  const list = config.slots[slot] ?? [];

  return (
    <div className="min-h-dvh bg-[#0a0a0a] px-3 py-5 text-white sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <header className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold">Монетизация</h1>
            <p className="text-[12px] text-white/45">Баннеры слотов и баннер поддержки — /ads.config.json</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[12.5px] text-white/60 hover:bg-white/[0.06]"
          >
            <LogOut className="h-3.5 w-3.5" /> Выйти
          </button>
        </header>

        {message && (
          <p
            className={`mt-4 rounded-lg border p-3 text-[12.5px] ${
              message.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            {message.text}
          </p>
        )}

        {/* slot tabs */}
        <nav className="mt-5 flex flex-wrap gap-1.5">
          {SLOTS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSlot(s.id)}
              className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors ${
                slot === s.id ? "bg-violet-600 text-white" : "bg-white/[0.06] text-white/55 hover:bg-white/[0.1]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <p className="mt-2 text-[11.5px] text-white/35">
          {SLOTS.find((s) => s.id === slot)?.hint}. Ротация: каждый день следующий включённый баннер.
        </p>

        {/* creatives of the active slot */}
        <div className="mt-4 space-y-3">
          {list.map((c, i) => (
            <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-white/70">Баннер {i + 1}</span>
                <div className="flex items-center gap-1">
                  <label className="mr-2 flex cursor-pointer items-center gap-1.5 text-[11.5px] text-white/50">
                    <input
                      type="checkbox"
                      checked={c.enabled !== false}
                      onChange={(e) => patchCreative(i, { enabled: e.target.checked })}
                      className="accent-violet-500"
                    />
                    показывать
                  </label>
                  <button
                    type="button"
                    onClick={() => moveCreative(i, -1)}
                    disabled={i === 0}
                    aria-label="Выше"
                    className="rounded-md p-1.5 text-white/50 hover:bg-white/[0.08] disabled:opacity-25"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveCreative(i, 1)}
                    disabled={i === list.length - 1}
                    aria-label="Ниже"
                    className="rounded-md p-1.5 text-white/50 hover:bg-white/[0.08] disabled:opacity-25"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlotList(slot, list.filter((_, j) => j !== i))}
                    aria-label="Удалить"
                    className="rounded-md p-1.5 text-rose-400/80 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Тип"
                  value={c.kind}
                  onChange={(v) => patchCreative(i, { kind: v as SlotCreative["kind"] })}
                />
                <Field label="Ссылка (https:// или /путь)" value={c.linkUrl ?? ""} onChange={(v) => patchCreative(i, { linkUrl: v })} />
                <Field label="Заголовок" value={c.title ?? ""} onChange={(v) => patchCreative(i, { title: v })} />
                <Field label="Кнопка (CTA)" value={c.cta ?? ""} onChange={(v) => patchCreative(i, { cta: v })} />
                <Field wide label="Текст" value={c.text ?? ""} onChange={(v) => patchCreative(i, { text: v })} />
                {c.kind !== "donate" && c.kind !== "image" && (
                  <Field
                    wide
                    label="HTML-фрейм (/ads/…html или https://…)"
                    value={c.frameUrl ?? ""}
                    onChange={(v) => patchCreative(i, { frameUrl: v })}
                  />
                )}
                {c.kind === "image" && (
                  <div className="rounded-lg border border-white/10 bg-white/[0.04] p-2.5 sm:col-span-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
                        Картинка баннера
                      </span>
                      <label
                        className={`flex cursor-pointer items-center gap-1.5 rounded-md bg-violet-600/80 px-2.5 py-1.5 text-[12px] font-semibold text-white hover:bg-violet-500 ${
                          uploading !== null ? "pointer-events-none opacity-60" : ""
                        }`}
                      >
                        {uploading === i ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {uploading === i ? "Загружаю…" : "Загрузить с устройства"}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void uploadImage(i, f);
                          }}
                        />
                      </label>
                      <span className="text-[11px] text-white/35">PNG / JPEG / WebP / GIF, до 2 МБ — или вставь URL вручную</span>
                    </div>
                    {c.imageUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={c.imageUrl}
                        alt=""
                        className="mt-2 max-h-20 rounded-md border border-white/10 bg-white/5 object-contain"
                      />
                    )}
                    <div className="mt-2">
                      <Field
                        label="Картинка (URL https://… или /ads/…)"
                        value={c.imageUrl ?? ""}
                        onChange={(v) => patchCreative(i, { imageUrl: v })}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
          {list.length < 8 && (
            <button
              type="button"
              onClick={addCreative}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 py-3 text-[12.5px] font-semibold text-white/50 hover:bg-white/[0.04]"
            >
              <Plus className="h-4 w-4" /> Добавить баннер
            </button>
          )}
        </div>

        {/* support banner */}
        <section className="mt-7 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-white/75">Баннер «Поддержать проект»</h2>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-white/50">
              <input
                type="checkbox"
                checked={config.support.enabled !== false}
                onChange={(e) =>
                  setConfig((c) => (c ? { ...c, support: { ...c.support, enabled: e.target.checked } } : c))
                }
                className="accent-violet-500"
              />
              показывать
            </label>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              label="Ссылка баннера"
              value={config.support.linkUrl ?? "/donate"}
              onChange={(v) => setConfig((c) => (c ? { ...c, support: { ...c.support, linkUrl: v } } : c))}
            />
          </div>
          <p className="mt-3 text-[11px] text-white/35">
            Тексты ниже перекрывают встроенные переводы. Пусто — остаётся стандартная надпись на языке приложения.
          </p>
          <div className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {LANGS.map((l) => (
              <div key={l.id} className="rounded-lg border border-white/[0.07] p-2.5">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/40">{l.label}</p>
                <div className="space-y-2">
                  <input
                    value={config.support.texts?.[l.id]?.title ?? ""}
                    onChange={(e) => patchSupportTexts(l.id, { title: e.target.value })}
                    placeholder="Заголовок"
                    className="w-full rounded-md border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12.5px] placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
                  />
                  <textarea
                    value={config.support.texts?.[l.id]?.text ?? ""}
                    onChange={(e) => patchSupportTexts(l.id, { text: e.target.value })}
                    placeholder="Описание"
                    rows={2}
                    className="w-full resize-none rounded-md border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12.5px] placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
                  />
                  <input
                    value={config.support.texts?.[l.id]?.cta ?? ""}
                    onChange={(e) => patchSupportTexts(l.id, { cta: e.target.value })}
                    placeholder="Кнопка"
                    className="w-full rounded-md border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[12.5px] placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="sticky bottom-0 -mx-3 mt-6 border-t border-white/10 bg-[#0a0a0a]/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-[14px] font-semibold text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить и опубликовать
          </button>
          <p className="mt-1.5 text-center text-[11px] text-white/35">
            Сохранение коммитит ads.config.json в репозиторий — Vercel пересобирает сайт (~2 мин)
          </p>
        </div>
      </div>
    </div>
  );
}
