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
 * invoice; crypto providers (Cryptomus checkout / MoonPay card on-ramp /
 * CryptAPI forwarding) each render their own card when their env is set.
 */

const STAR_AMOUNTS = [25, 50, 100, 250];

type Provider = "cryptomus" | "moonpay" | "cryptapi";

// presets per provider; minimums are also enforced server-side
const PROVIDER_AMOUNTS: Record<Provider, number[]> = {
  cryptomus: [3, 5, 10, 20],
  moonpay: [20, 50, 100, 200],
  cryptapi: [10, 20, 50, 100],
};

const PROVIDER_META: Record<Provider, { title: string; sub: string }> = {
  cryptomus: {
    title: "Оплата картой · Карткою або криптою",
    sub: "Visa/Mastercard или крипта — поступление в USDT",
  },
  moonpay: {
    title: "Оплата картой · Карткою",
    sub: "Visa/Mastercard — USDT идёт прямо в кошелёк проекта",
  },
  cryptapi: {
    title: "USDT TRC-20 · Криптою",
    sub: "Без KYC — перевод идёт прямо в кошелёк проекта",
  },
};

function GatewayCard({ provider }: { provider: Provider }) {
  const amounts = PROVIDER_AMOUNTS[provider];
  const [amount, setAmount] = useState(amounts[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errMin, setErrMin] = useState<number | null>(null);
  const [qr, setQr] = useState<{
    addressIn: string;
    qrImg: string | null;
    minCoin: number | null;
    chain: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const copyAddress = async () => {
    if (!qr) return;
    try {
      await navigator.clipboard.writeText(qr.addressIn);
      setCopied(true);
      haptic("light");
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard blocked (webview) — the address stays selectable
    }
  };

  const send = async (amountOverride?: number) => {
    const usd = amountOverride ?? amount;
    haptic("medium");
    setBusy(true);
    setErr(null);
    setErrMin(null);
    try {
      const res = await fetch("/api/donate/crypto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountUsd: usd, provider }),
        cache: "no-store",
      });
      const data = (await res.json()) as {
        url?: string;
        kind?: string;
        addressIn?: string;
        qr?: string | null;
        minCoin?: number | null;
        chain?: string;
        error?: string;
        min?: number;
      };
      if (data.url) {
        openLink(data.url); // hosted checkout (Cryptomus) / signed widget (MoonPay)
      } else if (data.addressIn) {
        setQr({
          addressIn: data.addressIn,
          qrImg: data.qr ?? null,
          minCoin: data.minCoin ?? null,
          chain: data.chain ?? "TRON (TRC-20)",
        });
      } else {
        setErr(data.error ?? "unavailable");
        setErrMin(data.min ?? null);
      }
    } catch {
      setErr("unavailable");
    } finally {
      setBusy(false);
    }
  };

  const meta = PROVIDER_META[provider];
  const Icon = provider === "cryptapi" ? Bitcoin : CreditCard;

  return (
    <section className="mt-5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[14.5px] font-semibold">{meta.title}</p>
          <p className="text-[12px] text-white/45">{meta.sub}</p>
        </div>
      </div>

      {provider === "cryptapi" && qr ? (
        /* CryptAPI: deposit address + QR — funds forward straight to the wallet */
        <div className="mt-3.5">
          {qr.qrImg && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr.qrImg}
              alt="USDT TRC-20 QR"
              className="mx-auto h-52 w-52 rounded-2xl bg-white p-2"
            />
          )}
          <button
            type="button"
            onClick={() => void copyAddress()}
            className="mt-3 w-full rounded-xl border border-white/10 bg-white/[0.05] p-3 text-left transition-colors hover:bg-white/[0.08]"
          >
            <span className="block text-[11px] uppercase tracking-wide text-white/40">
              Адрес · Адреса ({qr.chain})
            </span>
            <span className="mt-1 block break-all font-mono text-[12.5px] text-white/90">
              {qr.addressIn}
            </span>
          </button>
          <p className="mt-1.5 text-center text-[11.5px] text-white/40">
            {copied
              ? "Скопировано! · Скопійовано!"
              : "Нажми, чтобы скопировать · Натисни, щоб скопіювати"}
          </p>
          {qr.minCoin ? (
            <p className="mt-1 text-center text-[11.5px] text-white/40">
              Минимум · Мінімум ≈ {qr.minCoin} USDT
            </p>
          ) : null}
          <p className="mt-1.5 text-center text-[12px] leading-relaxed text-white/45">
            Переведи сумму — деньги идут прямо в кошелёк проекта (комиссия ~1%).
            Перекази суму — кошти йдуть одразу в гаманець проєкту (комісія ~1%).
          </p>
          <button
            type="button"
            onClick={() => setQr(null)}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] text-[13.5px] font-medium text-white/70 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Назад · Назад
          </button>
        </div>
      ) : (
        <>
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {amounts.map((v) => (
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
                ${v}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy}
            className="mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-blue-500 text-[15px] font-semibold text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Icon className="h-5 w-5" />}
            {provider === "cryptapi"
              ? `Получить адрес для $${amount} · Отримати`
              : `Оплатить $${amount} · Оплатити`}
          </button>
          {err === "min_amount" && errMin ? (
            <p className="mt-2 text-center text-[12px] text-white/40">
              Минимум · Мінімум — {errMin} USDT
            </p>
          ) : err === "domain_not_verified" ? (
            <p className="mt-2 text-center text-[12px] text-white/40">
              Домен ещё не верифицирован в шлюзе — одноразовая верификация по инструкции /
              Домен ще не верифіковано в шлюзі
            </p>
          ) : err ? (
            <p className="mt-2 text-center text-[12px] text-white/40">
              Не удалось создать платёж — попробуйте позже / Не вдалося створити платіж
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

export default function DonatePage() {
  const [amount, setAmount] = useState(50);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const [gwProviders, setGwProviders] = useState<Provider[]>([]);
  const [thanks, setThanks] = useState(false);

  // gateway availability + «спасибо» after a hosted-checkout redirect (?paid=1)
  useEffect(() => {
    void fetch("/api/donate/crypto", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { enabled?: boolean; providers?: Provider[] } | null) => {
        setGwProviders(j?.providers ?? []);
      })
      .catch(() => undefined);
    try {
      if (window.location.search.includes("paid=1")) setThanks(true);
    } catch {
      // no window — ignore
    }
  }, []);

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

        {/* crypto providers — one card each, appear when their env is configured */}
        {gwProviders.map((p) => (
          <GatewayCard key={p} provider={p} />
        ))}

        {/* other options */}
        <section className="mt-5 space-y-2">
          {DONATE_OPTIONS.filter((o) => o.id !== "stars").map((option) => {
            const OptionIcon = option.icon === "crypto" ? Bitcoin : CreditCard;
            const live = Boolean(option.url);
            const inner = (
              <>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
                  <OptionIcon className="h-5 w-5" />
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
