"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Bitcoin, CheckCircle2, CreditCard, Heart, Loader2, Star } from "lucide-react";
import { DONATE_OPTIONS } from "@/lib/donate-config";
import { haptic, openLink } from "@/lib/telegram";
import { cn } from "@/lib/utils";

/**
 * /donate — support-the-project page. Linked from the in-app support banners
 * (ad slots) so listeners can keep UPlayer free. Bilingual RU/UA inline, like
 * the bot's /start message. Stars are paid via a bot-generated Telegram Stars
 * invoice; the external options in donate-config.ts go live as soon as their
 * links are filled in.
 */

const STAR_AMOUNTS = [25, 50, 100, 250];
const GATEWAY_AMOUNTS = [3, 5, 10, 20];

export default function DonatePage() {
  const [amount, setAmount] = useState(50);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const [gatewayEnabled, setGatewayEnabled] = useState(false);
  const [gwAmount, setGwAmount] = useState(5);
  const [gwBusy, setGwBusy] = useState(false);
  const [gwFailed, setGwFailed] = useState(false);
  const [thanks, setThanks] = useState(false);

  // gateway availability + «спасибо» after a Cryptomus payment redirect (?paid=1)
  useEffect(() => {
    void fetch("/api/donate/crypto", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { enabled?: boolean } | null) => setGatewayEnabled(Boolean(j?.enabled)))
      .catch(() => undefined);
    try {
      if (window.location.search.includes("paid=1")) setThanks(true);
    } catch {
      // no window — ignore
    }
  }, []);

  const sendGateway = async () => {
    haptic("medium");
    setGwBusy(true);
    setGwFailed(false);
    try {
      const res = await fetch("/api/donate/crypto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd: gwAmount }),
        cache: "no-store",
      });
      const data = (await res.json()) as { url?: string };
      if (data.url) {
        openLink(data.url);
      } else {
        setGwFailed(true);
      }
    } catch {
      setGwFailed(true);
    } finally {
      setGwBusy(false);
    }
  };

  const sendStars = async () => {
    haptic("medium");
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/donate/stars?amount=${amount}`, { cache: "no-store" });
      const data = (await res.json()) as { link?: string };
      if (data.link) {
        openLink(data.link);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0B0B0F] text-white">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-10 pt-[max(28px,env(safe-area-inset-top))]">
        {/* header */}
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-blue-500 shadow-[0_16px_40px_-12px_rgba(109,90,230,0.8)]">
            <Heart className="h-7 w-7 text-white" fill="currentColor" />
          </span>
          <h1 className="mt-4 text-[22px] font-bold leading-tight">
            Поддержать UPlayer · <span className="text-white/80">Підтримати</span>
          </h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-white/50">
            Приложение бесплатное — без подписки и оплаты. Серверы, источники музыки и разработка живут
            на поддержке слушателей.
          </p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-white/50">
            Додаток безкоштовний — без підписки й оплати. Сервери, джерела музики та розробка живуть
            на підтримці слухачів.
          </p>
        </div>

        {thanks && (
          <div className="mt-6 flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-[13.5px] font-medium text-emerald-200">
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0" />
            Спасибо за поддержку! · Дякуємо за підтримку!
          </div>
        )}

        {/* Telegram Stars */}
        <section className="mt-7 rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-500/[0.14] via-blue-500/[0.08] to-transparent p-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.08]">
              <Star className="h-5 w-5 text-amber-300" fill="currentColor" />
            </span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-semibold">Telegram Stars</p>
              <p className="text-[12px] text-white/45">
                Донат прямо в Telegram — без карт і реквізитів
              </p>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {STAR_AMOUNTS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  haptic("light");
                  setAmount(v);
                }}
                className={cn(
                  "h-9 min-w-[64px] rounded-full px-3 text-[13px] font-semibold tabular-nums transition-colors",
                  amount === v
                    ? "bg-white text-black"
                    : "border border-white/10 bg-white/[0.05] text-white/60 hover:text-white/90"
                )}
              >
                {v} ⭐
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void sendStars()}
            disabled={busy}
            className="mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-blue-500 text-[15px] font-semibold text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Star className="h-5 w-5" fill="currentColor" />}
            Отправить {amount} ⭐ · Надіслати
          </button>
          {failed && (
            <p className="mt-2 text-center text-[12px] text-white/40">
              Stars недоступны — откройте страницу внутри Telegram / відкрийте сторінку в Telegram
            </p>
          )}
        </section>

        {/* card / crypto gateway (Cryptomus) — appears when its keys are configured */}
        {gatewayEnabled && (
          <section className="mt-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
                <CreditCard className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[14.5px] font-semibold">Оплата картой · Карткою або криптою</p>
                <p className="text-[12px] text-white/45">
                  Visa/Mastercard или крипта — поступление в USDT
                </p>
              </div>
            </div>
            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {GATEWAY_AMOUNTS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    haptic("light");
                    setGwAmount(v);
                  }}
                  className={cn(
                    "h-9 min-w-[64px] rounded-full px-3 text-[13px] font-semibold tabular-nums transition-colors",
                    gwAmount === v
                      ? "bg-white text-black"
                      : "border border-white/10 bg-white/[0.05] text-white/60 hover:text-white/90"
                  )}
                >
                  ${v}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void sendGateway()}
              disabled={gwBusy}
              className="mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-blue-500 text-[15px] font-semibold text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {gwBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
              Оплатить ${gwAmount} · Оплатити
            </button>
            {gwFailed && (
              <p className="mt-2 text-center text-[12px] text-white/40">
                Не удалось создать счёт — попробуйте позже / Не вдалося створити рахунок
              </p>
            )}
          </section>
        )}

        {/* other options */}
        <section className="mt-5 space-y-2">
          {DONATE_OPTIONS.filter((o) => o.id !== "stars").map((option) => {
            const Icon = option.icon === "crypto" ? Bitcoin : CreditCard;
            const live = Boolean(option.url);
            const inner = (
              <>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-white">{option.label}</span>
                  <span className="block truncate text-[12px] text-white/45">{option.descRu}</span>
                  <span className="block truncate text-[12px] text-white/35">{option.descUa}</span>
                </span>
                {!live && (
                  <span className="shrink-0 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/40">
                    Скоро / Незабаром
                  </span>
                )}
              </>
            );
            return live ? (
              <a
                key={option.id}
                href={option.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 transition-colors hover:bg-white/[0.06]"
              >
                {inner}
              </a>
            ) : (
              <div
                key={option.id}
                className="flex items-center gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.02] p-3.5 opacity-60"
              >
                {inner}
              </div>
            );
          })}
        </section>

        {/* back */}
        <a
          href="/"
          className="mt-7 flex h-12 items-center justify-center gap-2 self-stretch rounded-2xl border border-white/[0.1] bg-white/[0.04] text-[14px] font-medium text-white/70 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-4.5 w-4.5" />
          Вернуться в плеер · Повернутися до плеєра
        </a>

        <p className="mt-5 text-center text-[11.5px] text-white/30">
          UPlayer — слушай бесплатно · слухай безкоштовно
        </p>
      </div>
    </div>
  );
}
