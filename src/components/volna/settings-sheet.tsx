"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { Lang, resolveLang, ThemeChoice, useSettings } from "@/lib/store/settings";
import { useT } from "@/lib/i18n";
import { getTgUser, haptic } from "@/lib/telegram";
import { canInstall, isStandalone, onInstallAvailability, promptInstall } from "@/lib/pwa";
import { cn } from "@/lib/utils";

/** Settings bottom sheet: appearance, language, playback, install, feedback. */
export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const settings = useSettings();
  const [tgScheme, setTgScheme] = useState<"dark" | "light" | null>(null);
  const [installable, setInstallable] = useState(false);
  const [installed, setInstalled] = useState(false);
  const tgUser = getTgUser();

  useEffect(() => {
    // colorScheme is only available after the Telegram SDK loads
    const id = setTimeout(() => {
      const tg = window.Telegram?.WebApp;
      setTgScheme(tg?.colorScheme ?? null);
    }, 300);
    return () => clearTimeout(id);
  }, [open]);

  useEffect(() => {
    const update = () => {
      setInstallable(canInstall());
      setInstalled(isStandalone());
    };
    update();
    return onInstallAvailability(update);
  }, [open]);

  const langs: Array<{ id: Lang; label: string }> = [
    { id: "ru", label: "RU" },
    { id: "en", label: "EN" },
    { id: "az", label: "AZ" },
  ];
  const themes: Array<{ id: ThemeChoice; label: string }> = [
    { id: "telegram", label: t("theme_telegram") },
    { id: "dark", label: t("theme_dark") },
    { id: "light", label: t("theme_light") },
  ];

  const doInstall = async () => {
    haptic("light");
    const ok = await promptInstall();
    if (ok) toast.success(t("profile_install"));
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="backdrop"
            type="button"
            aria-label="Закрыть"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] cursor-default bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            key="sheet"
            role="dialog"
            aria-label={t("settings_title")}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            className="fixed inset-x-0 bottom-0 z-[61] mx-auto max-w-[520px] rounded-t-3xl border-t border-white/[0.08] bg-[#15131C] pb-[max(14px,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-center justify-between px-5 pb-2 pt-4">
              <h2 className="font-display text-[17px] font-bold text-white">{t("settings_title")}</h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={onClose}
                className="rounded-full bg-white/[0.06] p-2 text-white/60 transition-colors hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="volna-scroll max-h-[60vh] space-y-5 overflow-y-auto px-5 pb-4 pt-2">
              {/* appearance */}
              <section aria-label={t("settings_appearance")}>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-white/40">
                  {t("settings_appearance")}
                </h3>
                <div className="flex rounded-2xl border border-white/[0.08] bg-white/[0.04] p-1">
                  {themes.map((th) => (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => {
                        haptic("light");
                        settings.setTheme(th.id);
                      }}
                      className={cn(
                        "h-9 flex-1 rounded-xl text-[12.5px] font-medium transition-colors",
                        settings.theme === th.id ? "bg-white text-black" : "text-white/55 hover:text-white/85"
                      )}
                    >
                      {th.label}
                      {th.id === "telegram" && tgScheme ? (
                        <span className="ml-1 text-[10px] text-white/40">({tgScheme === "dark" ? t("theme_dark") : t("theme_light")})</span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </section>

              {/* language */}
              <section aria-label={t("settings_language")}>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-white/40">
                  {t("settings_language")}
                </h3>
                <div className="flex rounded-2xl border border-white/[0.08] bg-white/[0.04] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      settings.setLang("auto");
                    }}
                    className={cn(
                      "h-9 flex-1 rounded-xl text-[12.5px] font-medium transition-colors",
                      settings.lang === "auto" ? "bg-white text-black" : "text-white/55 hover:text-white/85"
                    )}
                  >
                    {t("theme_telegram")} · {resolveLang(settings).toUpperCase()}
                  </button>
                  {langs.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => {
                        haptic("light");
                        settings.setLang(l.id);
                      }}
                      className={cn(
                        "h-9 flex-1 rounded-xl text-[12.5px] font-medium transition-colors",
                        settings.lang === l.id ? "bg-white text-black" : "text-white/55 hover:text-white/85"
                      )}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </section>

              {/* playback */}
              <section aria-label={t("settings_playback")}>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-white/40">
                  {t("settings_playback")}
                </h3>
                <ToggleRow
                  label={t("settings_autoplay")}
                  hint={t("settings_autoplay_hint")}
                  checked={settings.autoplay}
                  onChange={(v) => {
                    haptic("light");
                    settings.setAutoplay(v);
                  }}
                />
                <ToggleRow
                  label={t("settings_hide_previews")}
                  hint={t("settings_hide_previews_hint")}
                  checked={settings.hidePreviews}
                  onChange={(v) => {
                    haptic("light");
                    settings.setHidePreviews(v);
                  }}
                />
              </section>

              {/* account */}
              <section aria-label={t("settings_account")}>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-white/40">
                  {t("settings_account")}
                </h3>
                <div className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 text-[15px] font-bold text-white">
                    {(tgUser?.name ?? "Г")[0]}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-white">{tgUser?.name ?? t("profile_guest")}</p>
                    {tgUser?.username && <p className="truncate text-[12px] text-white/40">@{tgUser.username}</p>}
                  </div>
                </div>
              </section>

              {/* install */}
              {!installed && (
                <button
                  type="button"
                  onClick={() => void doInstall()}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors",
                    installable
                      ? "border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-blue-500/15 hover:from-violet-500/25"
                      : "border-white/[0.06] bg-white/[0.03] opacity-70"
                  )}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-violet-300">
                    <Download className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-white">{t("profile_install")}</span>
                    <span className="block text-[12px] text-white/40">{t("profile_install_hint")}</span>
                  </span>
                </button>
              )}
            </div>

            <div className="px-5 pb-1 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 w-full rounded-2xl bg-white text-[14.5px] font-semibold text-black transition-transform active:scale-[0.98]"
              >
                {t("settings_done")}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function ToggleRow({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="mb-2 flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 text-left focus-visible:outline-none"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-white">{label}</span>
        <span className="block text-[12px] text-white/40">{hint}</span>
      </span>
      <span
        className={cn(
          "relative h-6 w-10 shrink-0 rounded-full transition-colors",
          checked ? "bg-gradient-to-r from-violet-500 to-blue-500" : "bg-white/[0.12]"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
            checked ? "left-[18px]" : "left-0.5"
          )}
        />
      </span>
    </button>
  );
}
