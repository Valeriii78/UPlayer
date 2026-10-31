"use client";

import { useRef, useState } from "react";
import { ArrowLeft, FileUp, Link2, ListPlus, Loader2, Play, Plus, Trash2 } from "lucide-react";
import { Track } from "@/lib/types";
import { Playlist, usePlaylists } from "@/lib/store/playlists";
import { parseTrackLines, resolveStub } from "@/lib/stub-resolver";
import { TrackRow } from "@/components/volna/track-row";
import { usePlayer } from "@/lib/store/player";
import { haptic } from "@/lib/telegram";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Playlists tab, as in the original: list + create, and the «Импорт музыки»
 * block with two modes — «По ссылке» (YouTube / Яндекс Музыка / SoundCloud /
 * Audius) and «Списком» («Исполнитель — Название» lines or CSV from Exportify).
 */
export function PlaylistsTab() {
  const t = useT();
  const playlists = usePlaylists((s) => s.playlists);
  const create = usePlaylists((s) => s.create);
  const remove = usePlaylists((s) => s.remove);
  const setTracks = usePlaylists((s) => s.setTracks);
  const playTrack = usePlayer((s) => s.playTrack);

  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const open = playlists.find((p) => p.id === openId) ?? null;

  const submitCreate = () => {
    if (!newName.trim()) {
      setCreating(false);
      return;
    }
    haptic("light");
    const pl = create(newName);
    setNewName("");
    setCreating(false);
    setOpenId(pl.id);
  };

  if (open) {
    return (
      <PlaylistDetail
        playlist={open}
        onBack={() => setOpenId(null)}
        onDelete={() => {
          remove(open.id);
          setOpenId(null);
        }}
        onPlayAll={() => open.tracks.length && playTrack(open.tracks[0], open.tracks)}
      />
    );
  }

  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-[22px] font-bold">{t("tab_playlists")}</h2>
        <button
          type="button"
          aria-label={t("playlists_create")}
          onClick={() => {
            haptic("light");
            setCreating(true);
          }}
          className="rounded-full bg-gradient-to-r from-violet-600 to-blue-600 p-2 text-white shadow-lg shadow-violet-900/30"
        >
          <Plus className="h-[18px] w-[18px]" />
        </button>
      </div>

      {creating && (
        <div className="flex gap-2">
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitCreate()}
            placeholder={t("playlists_name")}
            className="h-11 flex-1 rounded-2xl border border-white/[0.08] bg-white/[0.05] px-4 text-[14px] text-white placeholder:text-white/30 focus:border-violet-500/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={submitCreate}
            className="h-11 rounded-2xl bg-white px-4 text-[13px] font-semibold text-black"
          >
            OK
          </button>
        </div>
      )}

      {playlists.length === 0 && !creating && (
        <p className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-5 py-8 text-center text-[14px] text-white/45">
          {t("playlists_empty")}
        </p>
      )}

      <div className="space-y-2">
        {playlists.map((pl) => (
          <button
            key={pl.id}
            type="button"
            onClick={() => {
              haptic("light");
              setOpenId(pl.id);
            }}
            className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.06]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600/60 to-blue-600/60">
              <ListPlus className="h-5 w-5 text-white/90" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-white">{pl.name}</p>
              <p className="text-[12px] text-white/40">{t("playlist_tracks_n").replace("{n}", String(pl.tracks.length))}</p>
            </div>
            {pl.tracks.length > 0 && (
              <span
                role="button"
                tabIndex={0}
                aria-label={t("playlist_play_all")}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic("medium");
                  playTrack(pl.tracks[0], pl.tracks);
                }}
                onKeyDown={(e) => e.key === "Enter" && playTrack(pl.tracks[0], pl.tracks)}
                className="rounded-full bg-white/10 p-2.5 text-white"
              >
                <Play className="h-4 w-4" fill="currentColor" />
              </span>
            )}
          </button>
        ))}
      </div>

      <ImportBlock
        onImport={(name, tracks) => {
          const pl = create(name);
          setTracks(pl.id, tracks);
          setOpenId(pl.id);
        }}
      />
    </div>
  );
}

function ImportBlock({ onImport }: { onImport: (name: string, tracks: Track[]) => void }) {
  const t = useT();
  const [mode, setMode] = useState<"link" | "list">("link");
  const [url, setUrl] = useState("");
  const [listText, setListText] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; added: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");

  const importByLink = async () => {
    if (!url.trim()) return;
    haptic("medium");
    setBusy(true);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const j = (await res.json()) as { name?: string; tracks?: Track[]; stubs?: Array<{ artist: string; title: string }>; error?: string };
      if (j.tracks?.length) {
        onImport(j.name ?? "Импорт", j.tracks);
        toast.success(`${t("import_done")} · ${j.tracks.length}`);
        setUrl("");
        return;
      }
      if (j.stubs?.length) {
        await resolveStubs(j.name ?? "Импорт", j.stubs);
        setUrl("");
        return;
      }
      toast.error(j.error === "unsupported" ? t("import_unsupported") : t("import_failed"));
    } catch {
      toast.error(t("import_failed"));
    } finally {
      setBusy(false);
    }
  };

  const resolveStubs = async (name: string, stubs: Array<{ artist: string; title: string }>) => {
    const tracks: Track[] = [];
    let skipped = 0;
    setProgress({ done: 0, total: stubs.length, added: 0 });
    for (let i = 0; i < stubs.length; i += 1) {
      if (stoppedRef.current) break;
      const tr = await resolveStub(stubs[i].artist, stubs[i].title);
      if (tr) tracks.push(tr);
      else skipped += 1;
      setProgress({ done: i + 1, total: stubs.length, added: tracks.length });
    }
    setProgress(null);
    if (tracks.length) {
      onImport(name, tracks);
      toast.success(`${t("import_done")} · ${tracks.length} ${t("import_added")}, ${skipped} ${t("import_skipped")}`);
    } else {
      toast.error(t("import_empty_list"));
    }
  };

  const stoppedRef = useRef(false);

  const importByList = async () => {
    const lines = parseTrackLines(listText);
    if (!lines.length) {
      toast.error(t("import_empty_list"));
      return;
    }
    haptic("medium");
    setBusy(true);
    stoppedRef.current = false;
    try {
      await resolveStubs(name.trim() || `Импорт ${new Date().toLocaleDateString("ru-RU")}`, lines);
      setListText("");
      setName("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4" aria-label={t("import_title")}>
      <h3 className="font-display text-[16px] font-bold">{t("import_title")}</h3>

      <div className="mt-3 flex gap-2" role="tablist">
        {(["link", "list"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "h-8 rounded-full px-3.5 text-[12.5px] font-medium transition-colors",
              mode === m ? "bg-white text-black" : "border border-white/10 bg-white/[0.04] text-white/55"
            )}
          >
            {m === "link" ? t("import_tab_link") : t("import_tab_list")}
          </button>
        ))}
      </div>

      {mode === "link" ? (
        <div className="mt-3 space-y-2">
          <p className="text-[12px] leading-snug text-white/40">{t("import_hint")}</p>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !busy && void importByLink()}
                placeholder={t("import_placeholder")}
                className="h-11 w-full rounded-xl border border-white/[0.08] bg-white/[0.05] pl-9 pr-3 text-[13px] text-white placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={busy || !url.trim()}
              onClick={() => void importByLink()}
              className="h-11 shrink-0 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("import_start")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-[12px] leading-snug text-white/40">{t("import_list_hint")}</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("playlists_name")}
            className="h-10 w-full rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 text-[13px] text-white placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
          />
          <textarea
            value={listText}
            onChange={(e) => setListText(e.target.value)}
            rows={4}
            placeholder={t("import_list_placeholder")}
            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.05] p-3 text-[13px] text-white placeholder:text-white/25 focus:border-violet-500/60 focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 512 * 1024) {
                  toast.error(t("import_failed"));
                  return;
                }
                void f.text().then((txt) => setListText(txt));
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex h-11 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[13px] text-white/70"
            >
              <FileUp className="h-4 w-4" />
              CSV
            </button>
            <button
              type="button"
              disabled={busy || !listText.trim()}
              onClick={() => void importByList()}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t("import_start")}
            </button>
            {busy && (
              <button
                type="button"
                onClick={() => {
                  stoppedRef.current = true;
                }}
                className="h-11 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-[13px] text-white/70"
              >
                {t("import_stop")}
              </button>
            )}
          </div>
        </div>
      )}

      {progress && (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all"
              style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
            />
          </div>
          <p className="mt-1 text-[11.5px] text-white/40">
            {progress.done}/{progress.total} · {progress.added} {t("import_added")}
          </p>
        </div>
      )}
    </section>
  );
}

function PlaylistDetail({
  playlist,
  onBack,
  onDelete,
  onPlayAll,
}: {
  playlist: Playlist;
  onBack: () => void;
  onDelete: () => void;
  onPlayAll: () => void;
}) {
  const t = useT();
  const removeTrack = usePlaylists((s) => s.removeTrack);

  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Назад"
          onClick={onBack}
          className="rounded-full border border-white/[0.08] bg-white/[0.04] p-2 text-white/70"
        >
          <ArrowLeft className="h-[18px] w-[18px]" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-[19px] font-bold">{playlist.name}</h2>
          <p className="text-[12px] text-white/40">{t("playlist_tracks_n").replace("{n}", String(playlist.tracks.length))}</p>
        </div>
        {playlist.tracks.length > 0 && (
          <>
            <button
              type="button"
              onClick={onPlayAll}
              aria-label={t("playlist_play_all")}
              className="rounded-full bg-gradient-to-r from-violet-600 to-blue-600 p-2.5 text-white"
            >
              <Play className="h-4 w-4" fill="currentColor" />
            </button>
            <button
              type="button"
              aria-label={t("playlist_delete")}
              onClick={() => {
                if (window.confirm(t("playlist_delete_confirm"))) onDelete();
              }}
              className="rounded-full border border-white/[0.08] bg-white/[0.04] p-2 text-white/50 hover:text-red-400"
            >
              <Trash2 className="h-[18px] w-[18px]" />
            </button>
          </>
        )}
      </div>

      {playlist.tracks.length === 0 ? (
        <p className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-5 py-8 text-center text-[13.5px] text-white/45">
          {t("playlist_empty_detail")}
        </p>
      ) : (
        <div className="space-y-0.5">
          {playlist.tracks.map((track) => (
            <TrackRow key={track.id} track={track} queue={playlist.tracks} onRemove={() => removeTrack(playlist.id, track.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
