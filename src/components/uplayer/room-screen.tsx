"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Copy,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { RoomSnapshot, expectedPosition } from "@/lib/room-protocol";
import { createRoom, fetchSnapshot, getRoomUser, sendAction } from "@/lib/room-client";
import { searchTracks } from "@/lib/audius-client";
import { Track } from "@/lib/types";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { Artwork } from "@/components/uplayer/artwork";
import { getTgUser, haptic, openLink } from "@/lib/telegram";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Слушаем вместе — shared listening room.
 * The server owns the playback state; every client polls a snapshot and keeps
 * its local audio element in sync. Anyone can control playback, exactly like
 * in the original bot.
 */
export function RoomScreen() {
  const t = useT();
  const open = usePlayer((s) => s.roomOpen);
  const setOpen = usePlayer((s) => s.setRoomOpen);
  const setRoomControl = usePlayer((s) => s.setRoomControl);

  const [busy, setBusy] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);

  const applySnapshot = useCallback(
    (snap: RoomSnapshot) => {
      const prev = roomRef.current;
      roomRef.current = snap;
      setRoom(snap);

      const player = usePlayer.getState();
      const a = (window as unknown as { __uplayerAudio?: HTMLAudioElement }).__uplayerAudio;

      const queue = snap.queue.map((e) => e.track);
      const nextTrack = snap.player.track;
      const pos = expectedPosition(snap.player);

      if (!nextTrack) {
        // nothing is playing server-side; stop if we were playing a room track
        if (player.roomCode && a && !a.paused) a.pause();
        return;
      }

      if (!prev || !prev.player.track || prev.player.track.id !== nextTrack.id) {
        // new track for everyone — start at the authoritative position
        player.playRoomTrack(nextTrack, pos, [nextTrack, ...queue], 0);
        return;
      }

      // same track: sync play/pause and correct drift
      if (a) {
        if (snap.player.isPlaying && a.paused) void a.play().catch(() => undefined);
        if (!snap.player.isPlaying && !a.paused) a.pause();
        if (snap.player.isPlaying && Math.abs(a.currentTime - pos) > 2.5) {
          try {
            a.currentTime = pos;
          } catch {
            // live stream — ignore
          }
        }
      }
    },
    []
  );

  const code = room?.code ?? null;

  // wire player controls -> room actions while the room session is active
  useEffect(() => {
    if (!code) return;
    setRoomControl(code, (action) => {
      void sendAction(code, action).then((snap) => {
        if (snap) applySnapshot(snap);
      });
    });
    return () => setRoomControl(null, null);
  }, [code, setRoomControl, applySnapshot]);

  // polling loop: heartbeat + snapshot diff every 2 seconds
  useEffect(() => {
    if (!code) return;
    let stopped = false;
    const poll = async () => {
      try {
        const snap = await fetchSnapshot(code);
        if (!stopped && snap) {
          if (snap.closed) {
            toast.error(t("room_closed"));
            leaveRoom(false);
            return;
          }
          applySnapshot(snap);
        }
      } catch {
        // transient network error — keep polling
      }
    };
    const id = setInterval(poll, 2000);
    void poll();
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [code]);

  const leaveRoom = (callServer = true) => {
    if (room && callServer) void sendAction(room.code, { type: "leave" });
    const a = (window as unknown as { __uplayerAudio?: HTMLAudioElement }).__uplayerAudio;
    if (a) a.pause();
    setRoomControl(null, null);
    roomRef.current = null;
    setRoom(null);
  };

  const create = async () => {
    setBusy(true);
    try {
      const snap = await createRoom("UPlayer");
      useLibrary.getState().markRoom();
      applySnapshot(snap);
      toast.success(t("room_joined"));
    } catch {
      toast.error(t("mix_fail"));
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    const code = codeInput.trim().toUpperCase();
    if (code.length < 4) return;
    setBusy(true);
    try {
      const snap = await sendAction(code, { type: "join" });
      if (!snap) {
        toast.error(t("room_not_found"));
        return;
      }
      useLibrary.getState().markRoom();
      applySnapshot(snap);
      toast.success(t("room_joined"));
    } catch {
      toast.error(t("room_not_found"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="room"
          role="dialog"
          aria-label={t("room_title")}
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 300 }}
          className="absolute inset-0 z-[55] flex flex-col overflow-hidden bg-[#0B0B0F]"
        >
          {/* header */}
          <div className="flex items-center justify-between border-b border-white/[0.05] px-4 pb-3 pt-[max(14px,env(safe-area-inset-top))]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-500">
                <Users className="h-5 w-5 text-white" />
              </span>
              <div>
                <h2 className="font-display text-[16px] font-bold leading-none text-white">{t("room_title")}</h2>
                <p className="mt-1 text-[11px] text-white/40">{t("room_subtitle")}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Закрыть"
              onClick={() => setOpen(false)}
              className="rounded-full bg-white/[0.06] p-2 text-white/70 transition-colors hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {!room ? (
            <JoinOrCreate
              busy={busy}
              codeInput={codeInput}
              setCodeInput={setCodeInput}
              onCreate={() => void create()}
              onJoin={() => void join()}
            />
          ) : (
            <RoomBody room={room} onLeave={() => leaveRoom()} onCloseAll={async () => {
              await sendAction(room.code, { type: "close" });
              toast.error(t("room_closed"));
              leaveRoom(false);
            }} onSnapshot={applySnapshot} />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
function JoinOrCreate({
  busy,
  codeInput,
  setCodeInput,
  onCreate,
  onJoin,
}: {
  busy: boolean;
  codeInput: string;
  setCodeInput: (v: string) => void;
  onCreate: () => void;
  onJoin: () => void;
}) {
  const t = useT();
  const me = getRoomUser();
  const tg = getTgUser();

  return (
    <div className="uplayer-scroll flex flex-1 flex-col justify-center gap-5 overflow-y-auto px-6 py-8">
      <div className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] text-violet-300">
            {tg?.photoUrl ? (
              <img src={tg.photoUrl} alt="" className="h-11 w-11 rounded-2xl object-cover" />
            ) : (
              <UserPlus className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{me.name}</p>
            <p className="text-[12px] text-white/40">{t("room_your_name")}</p>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          haptic("medium");
          onCreate();
        }}
        disabled={busy}
        className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-blue-500 text-[15px] font-semibold text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-[0.98] disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
        {t("room_create")}
      </button>

      <div className="flex items-center gap-3 text-[12px] text-white/30">
        <span className="h-px flex-1 bg-white/[0.08]" />
        {t("room_join")}
        <span className="h-px flex-1 bg-white/[0.08]" />
      </div>

      <div className="flex gap-2">
        <input
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          placeholder={t("room_code_placeholder")}
          maxLength={5}
          aria-label={t("room_code_label")}
          className="font-display h-[54px] flex-1 rounded-2xl border border-white/[0.08] bg-white/[0.05] px-4 text-center text-[18px] font-bold uppercase tracking-[0.3em] text-white placeholder:text-white/25 focus:outline-none focus:border-violet-500/60"
        />
        <button
          type="button"
          onClick={() => {
            haptic("light");
            onJoin();
          }}
          disabled={busy || codeInput.trim().length < 4}
          className="h-[54px] rounded-2xl bg-white px-5 text-[14px] font-semibold text-black transition-transform active:scale-[0.98] disabled:opacity-40"
        >
          {t("room_join")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function RoomBody({
  room,
  onLeave,
  onCloseAll,
  onSnapshot,
}: {
  room: RoomSnapshot;
  onLeave: () => void;
  onCloseAll: () => void;
  onSnapshot: (snap: RoomSnapshot) => void;
}) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);

  const track = room.player.track;
  const isHost = Boolean(room.hostId) && getRoomUser().id === room.hostId;

  // invite via Telegram share link
  const invite = () => {
    const url = typeof window !== "undefined" ? window.location.origin : "";
    const text = `${t("room_invite_text")} ${room.code}`;
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    openLink(shareUrl);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      toast.success(t("room_copy_code"));
    } catch {
      // clipboard unavailable
    }
  };

  // debounced track search for the queue
  useEffect(() => {
    if (!adding) return;
    const id = setTimeout(() => {
      const query = q.trim();
      if (!query) {
        setFound([]);
        return;
      }
      setSearching(true);
      searchTracks(query, 12)
        .then((list) => setFound(list))
        .catch(() => setFound([]))
        .finally(() => setSearching(false));
    }, 400);
    return () => clearTimeout(id);
  }, [q, adding]);

  const addTrack = (track: Track) => {
    haptic("light");
    void sendAction(room.code, { type: "addTrack", track }).then((snap) => {
      if (snap) {
        onSnapshot(snap);
        toast.success(t("room_added"));
      }
    });
  };

  const progress = track && track.duration > 0 ? Math.min(100, (expectedPosition(room.player) / track.duration) * 100) : 0;

  return (
    <>
      {/* room code bar */}
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => void copyCode()}
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.04] text-[14px] text-white/80 transition-colors hover:text-white"
        >
          <Copy className="h-4 w-4 text-violet-300" />
          <span className="font-display font-bold tracking-[0.25em]">{room.code}</span>
        </button>
        <button
          type="button"
          onClick={invite}
          className="flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-blue-500 px-4 text-[13.5px] font-semibold text-white transition-transform active:scale-[0.97]"
        >
          <UserPlus className="h-4 w-4" />
          {t("room_invite")}
        </button>
      </div>

      <div className="flex items-center justify-between px-4 pb-2 text-[12px] text-white/40">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          {room.users.length} {t("room_members")}
        </span>
        <span>{t("room_anyone")}</span>
      </div>

      <div className="uplayer-scroll flex-1 space-y-5 overflow-y-auto px-4 pb-6">
        {/* now playing card */}
        <section aria-label={t("room_now")} className="rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
          {track ? (
            <>
              <div className="flex items-center gap-3.5">
                <Artwork src={track.artworkSmall} alt={track.title} rounded="rounded-2xl" className="h-16 w-16" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-violet-300/80">
                    {room.player.isPlaying ? t("room_now") : t("pause")}
                  </p>
                  <p className="mt-1 truncate text-[16px] font-semibold text-white">{track.title}</p>
                  <p className="truncate text-[13px] text-white/45">{track.artist}</p>
                </div>
              </div>
              <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-blue-400" style={{ width: `${progress}%` }} />
              </div>
              <div className="mt-4 flex items-center justify-center gap-6">
                <button
                  type="button"
                  aria-label={t("prev_track")}
                  onClick={() => {
                    haptic("light");
                    void sendAction(room.code, { type: "prev" }).then((s) => s && onSnapshot(s));
                  }}
                  className="p-2 text-white/80"
                >
                  <SkipBack className="h-7 w-7" fill="currentColor" />
                </button>
                <button
                  type="button"
                  aria-label={room.player.isPlaying ? t("pause") : t("play")}
                  onClick={() => {
                    haptic("medium");
                    void sendAction(room.code, {
                      type: room.player.isPlaying ? "pause" : "play",
                      position: expectedPosition(room.player),
                    }).then((s) => s && onSnapshot(s));
                  }}
                  className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-95"
                >
                  {room.player.isPlaying ? <Pause className="h-7 w-7" fill="currentColor" /> : <Play className="h-7 w-7 translate-x-[2px]" fill="currentColor" />}
                </button>
                <button
                  type="button"
                  aria-label={t("next_track")}
                  onClick={() => {
                    haptic("light");
                    void sendAction(room.code, { type: "next", fromTrackId: track.id }).then((s) => s && onSnapshot(s));
                  }}
                  className="p-2 text-white/80"
                >
                  <SkipForward className="h-7 w-7" fill="currentColor" />
                </button>
              </div>
            </>
          ) : (
            <p className="py-6 text-center text-[14px] text-white/40">{t("room_empty_queue")}</p>
          )}
        </section>

        {/* add songs */}
        <section aria-label={t("room_add_songs")}>
          <button
            type="button"
            onClick={() => {
              haptic("light");
              setAdding((v) => !v);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-violet-500/40 bg-violet-500/[0.07] py-3 text-[14px] font-medium text-violet-200 transition-colors hover:bg-violet-500/[0.12]"
          >
            <ListPlus className="h-4.5 w-4.5" />
            {t("room_add_songs")}
          </button>

          {adding && (
            <div className="mt-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t("room_search_placeholder")}
                  className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.05] pl-10 pr-4 text-[14px] text-white placeholder:text-white/30 focus:outline-none focus:border-violet-500/60"
                />
                {searching && <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-violet-300" />}
              </div>
              <div className="max-h-[260px] space-y-0.5 overflow-y-auto uplayer-scroll rounded-2xl border border-white/[0.05] bg-white/[0.02] p-1">
                {found.map((track2) => (
                  <button
                    key={track2.id}
                    type="button"
                    onClick={() => addTrack(track2)}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-white/[0.05]"
                  >
                    <Artwork src={track2.artworkSmall} alt="" decorative rounded="rounded-lg" className="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-white">{track2.title}</span>
                      <span className="block truncate text-[12px] text-white/40">{track2.artist}</span>
                    </span>
                    <Plus className="h-4.5 w-4.5 shrink-0 text-violet-300" />
                  </button>
                ))}
                {q.trim() && !searching && found.length === 0 && (
                  <p className="py-4 text-center text-[13px] text-white/35">{t("search_nothing")}</p>
                )}
              </div>
            </div>
          )}
        </section>

        {/* shared queue */}
        <section aria-label={t("room_queue")}>
          <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
            {t("room_queue")} · {room.queue.length}
          </h3>
          {room.queue.length === 0 ? (
            <p className="rounded-2xl border border-white/[0.05] bg-white/[0.02] py-6 text-center text-[13px] text-white/35">
              {t("room_empty_queue")}
            </p>
          ) : (
            <div className="space-y-0.5">
              {room.queue.map((entry, idx) => (
                <div key={`${entry.track.id}-${idx}`} className="group flex items-center gap-2.5 rounded-2xl px-2 py-2 transition-colors hover:bg-white/[0.04]">
                  <Artwork src={entry.track.artworkSmall} alt="" decorative rounded="rounded-lg" className="h-10 w-10 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      void sendAction(room.code, { type: "playAt", index: idx }).then((s) => s && onSnapshot(s));
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[13.5px] font-medium text-white/90">{entry.track.title}</span>
                    <span className="block truncate text-[12px] text-white/40">
                      {entry.track.artist} · {entry.by}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label="Убрать из очереди"
                    onClick={() => {
                      haptic("light");
                      void sendAction(room.code, { type: "removeTrack", index: idx }).then((s) => s && onSnapshot(s));
                    }}
                    className="shrink-0 p-1.5 text-white/25 transition-colors hover:text-white/70"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* footer actions */}
      <div className="flex gap-2 border-t border-white/[0.05] px-4 pb-[max(14px,env(safe-area-inset-bottom))] pt-3">
        <button
          type="button"
          onClick={onLeave}
          className="h-11 flex-1 rounded-2xl border border-white/[0.1] bg-white/[0.04] text-[14px] font-medium text-white/70 transition-colors hover:text-white"
        >
          {t("room_leave")}
        </button>
        {isHost && (
          <button
            type="button"
            onClick={() => void onCloseAll()}
            className="h-11 flex-1 rounded-2xl border border-red-500/30 bg-red-500/10 text-[14px] font-medium text-red-300 transition-colors hover:bg-red-500/20"
          >
            {t("room_close_all")}
          </button>
        )}
      </div>
    </>
  );
}
