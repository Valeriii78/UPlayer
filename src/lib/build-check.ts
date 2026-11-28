"use client";

import { BUILD_STAMP } from "@/lib/build-info";
import { translate } from "@/lib/i18n";
import { resolveLang, useSettings } from "@/lib/store/settings";

/**
 * Build heartbeat: a Telegram Mini App webview can stay alive for days, so a
 * redeploy would never reach an already-open client. Poll the deployed stamp;
 * on a mismatch show a one-tap "update" toast that reloads the app.
 */

let timer: ReturnType<typeof setInterval> | null = null;
let dismissedFor = ""; // stamp the user declined — don't nag again

async function check() {
  try {
    const r = await fetch("/api/build-stamp", { cache: "no-store" });
    if (!r.ok) return;
    const data = (await r.json()) as { stamp?: string };
    const stamp = data.stamp;
    if (!stamp || stamp === BUILD_STAMP || stamp === dismissedFor) return;
    offerReload(stamp);
  } catch {
    // offline or restarting server — try again on the next tick
  }
}

let toastShown = false;

function offerReload(stamp: string) {
  if (toastShown) return;
  toastShown = true;
  const lang = resolveLang(useSettings.getState());
  // dynamic import keeps sonner out of the critical path
  import("sonner").then(({ toast }) => {
    toast(translate(lang, "update_available"), {
      id: "build-update",
      duration: Infinity,
      action: {
        label: translate(lang, "update_reload"),
        onClick: () => {
          try {
            if ("caches" in window) {
              caches.keys().then((keys) =>
                Promise.all(keys.map((k) => caches.delete(k)))
              );
            }
          } catch {
            // ignore — reload is the important part
          }
          window.location.reload();
        },
      },
      onDismiss: () => {
        dismissedFor = stamp;
      },
      onAutoClose: () => {
        dismissedFor = stamp;
      },
    });
  });
}

/** Start polling; call once from AppShell. Idempotent. */
export function startBuildCheck(): void {
  if (typeof window === "undefined" || timer) return;
  void check();
  timer = setInterval(check, 60_000);
  // a hidden webview becomes visible again — check immediately
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check();
  });

  // service worker self-heal: a stale client requested a chunk of an old
  // build and got a 404 → the SW wiped the caches and asks us to reload.
  // sessionStorage guard keeps a broken deploy from reload-looping.
  navigator.serviceWorker?.addEventListener("message", (event) => {
    if (event.data?.type !== "uplayer-stale-build") return;
    try {
      if (sessionStorage.getItem("uplayer-stale-reloaded") === "1") return;
      sessionStorage.setItem("uplayer-stale-reloaded", "1");
    } catch {
      // private mode — reload anyway, the SW guard is best effort
    }
    window.location.reload();
  });
}
