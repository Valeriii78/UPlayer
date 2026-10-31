"use client";

/**
 * YouTube playback backend based on the official IFrame Player API —
 * the same trick the original app uses («встроенный плеер» / EmbedDock).
 *
 * Works in every browser and Telegram webview regardless of the server's
 * IP reputation: no audio extraction involved. The iframe stays visually
 * hidden (1px) while only its audio is heard; controls are routed through
 * the player API.
 *
 * The controller mirrors the HTMLAudioElement surface used by the player
 * store (play/pause/seek/position/duration/volume + state callbacks).
 */

export type YtState = "playing" | "paused" | "ended" | "buffering" | "error";

export interface YtController {
  load(videoId: string, autoplay: boolean): Promise<void>;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  position(): number;
  duration(): number;
  paused(): boolean;
  setVolume(v01: number): void;
  destroy(): void;
  onState?: (state: YtState) => void;
}

type AnyPlayer = any;

let apiPromise: Promise<void> | null = null;

/** Load https://www.youtube.com/iframe_api once. */
function loadApi(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("client only"));
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<void>((resolve, reject) => {
    const w = window as unknown as {
      YT?: { Player: AnyPlayer; PlayerState: Record<string, number> };
      onYouTubeIframeAPIReady?: () => void;
    };
    if (w.YT?.Player) {
      resolve();
      return;
    }
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => reject(new Error("YouTube IFrame API failed to load"));
    document.head.appendChild(s);
    setTimeout(() => {
      if (!w.YT?.Player) reject(new Error("YouTube IFrame API timeout"));
    }, 15000);
  });
  return apiPromise;
}

let controller: YtController | null = null;

export function getYtController(): YtController {
  if (controller) return controller;

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1";
  document.body.appendChild(host);

  let player: AnyPlayer = null;
  let ready = false;
  let currentId: string | null = null;
  let stateCb: YtController["onState"];
  let tick: ReturnType<typeof setInterval> | null = null;
  let pausedFlag = true;

  const notify = (s: YtState) => stateCb?.(s);

  const startTick = () => {
    if (tick) return;
    tick = setInterval(() => {
      if (!player || pausedFlag) return;
      // timeupdate equivalent — the store polls position() on state changes
      notify("playing");
    }, 1000);
  };
  const stopTick = () => {
    if (tick) {
      clearInterval(tick);
      tick = null;
    }
  };

  controller = {
    set onState(cb: YtController["onState"]) {
      stateCb = cb;
    },
    get onState() {
      return stateCb;
    },

    load: (videoId, autoplay) =>
      new Promise<void>((resolve, reject) => {
        currentId = videoId;
        const mount = () => {
          if (player) {
            // reuse the existing iframe — loadVideoById keeps it alive
            try {
              player.loadVideoById({ videoId });
              if (!autoplay) {
                player.pauseVideo();
                pausedFlag = true;
              }
              resolve();
              return;
            } catch {
              try {
                player.destroy();
              } catch {
                /* replaced below */
              }
              player = null;
              ready = false;
            }
          }
          player = new (window as unknown as { YT: { Player: AnyPlayer } }).YT.Player(host, {
            videoId,
            width: 1,
            height: 1,
            playerVars: {
              autoplay: autoplay ? 1 : 0,
              controls: 0,
              disablekb: 1,
              playsinline: 1,
              rel: 0,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                ready = true;
                if (!autoplay) {
                  try {
                    player.pauseVideo();
                  } catch {
                    /* not started yet */
                  }
                }
                resolve();
              },
              onStateChange: (e: { data: number }) => {
                const S = (window as unknown as {
                  YT: { PlayerState: Record<string, number> };
                }).YT.PlayerState;
                if (e.data === S.PLAYING) {
                  pausedFlag = false;
                  startTick();
                  notify("playing");
                } else if (e.data === S.PAUSED) {
                  pausedFlag = true;
                  notify("paused");
                } else if (e.data === S.ENDED) {
                  pausedFlag = true;
                  notify("ended");
                } else if (e.data === S.BUFFERING) {
                  notify("buffering");
                }
              },
              onError: () => {
                pausedFlag = true;
                notify("error");
              },
            },
          });
        };
        loadApi()
          .then(mount)
          .catch(reject);
      }),

    play: () => {
      if (player && ready) {
        pausedFlag = false;
        player.playVideo();
      }
    },
    pause: () => {
      if (player && ready) {
        pausedFlag = true;
        player.pauseVideo();
      }
    },
    seek: (seconds) => {
      if (player && ready) {
        try {
          player.seekTo(seconds, true);
        } catch {
          /* not seekable yet */
        }
      }
    },
    position: () => {
      try {
        return player && ready ? Number(player.getCurrentTime() ?? 0) : 0;
      } catch {
        return 0;
      }
    },
    duration: () => {
      try {
        return player && ready ? Number(player.getDuration() ?? 0) : 0;
      } catch {
        return 0;
      }
    },
    paused: () => pausedFlag,
    setVolume: (v01) => {
      if (player && ready) {
        try {
          player.setVolume(Math.round(Math.max(0, Math.min(1, v01)) * 100));
        } catch {
          /* not ready */
        }
      }
    },
    destroy: () => {
      stopTick();
      try {
        player?.destroy?.();
      } catch {
        /* already gone */
      }
      player = null;
      ready = false;
      host.remove();
      controller = null;
    },
  };

  return controller;
}
