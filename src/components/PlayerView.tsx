import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Crop,
  GripHorizontal,
  Maximize,
  Minimize,
  MoveHorizontal,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RotateCw,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { createTauriVideoClient } from "@get-air/video-tauri";
import type { MediaTrack, TrackKind, VideoController, VideoFitMode } from "@get-air/video";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useApp } from "../lib/store";
import { api, errText } from "../lib/api";
import { cx } from "../lib/format";
import type { Channel } from "../lib/types";
import { isAndroidDevice, isTvDevice, preferredEngine } from "../lib/tv";
import { Art } from "./Art";
import { EpgSchedule } from "./EpgSchedule";
import { NowOnAir } from "../views/GuideView";

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const SKIP_SECONDS = 15;
type PipResizeDirection = "NorthWest" | "NorthEast" | "SouthWest" | "SouthEast";

const PIP_RESIZE_HANDLES: ReadonlyArray<{
  direction: PipResizeDirection;
  className: string;
  mark: string;
  cursor: string;
  label: string;
}> = [
  { direction: "NorthWest", className: "left-0 top-0 h-5 w-5", mark: "left-1 top-1 rounded-tl-[3px] border-l-2 border-t-2", cursor: "nwse-resize", label: "Ridimensiona in alto a sinistra" },
  { direction: "NorthEast", className: "right-0 top-0 h-5 w-5", mark: "right-1 top-1 rounded-tr-[3px] border-r-2 border-t-2", cursor: "nesw-resize", label: "Ridimensiona in alto a destra" },
  { direction: "SouthWest", className: "bottom-0 left-0 h-5 w-5", mark: "left-1 bottom-1 rounded-bl-[3px] border-l-2 border-b-2", cursor: "nesw-resize", label: "Ridimensiona in basso a sinistra" },
  { direction: "SouthEast", className: "bottom-0 right-0 h-5 w-5", mark: "right-1 bottom-1 rounded-br-[3px] border-r-2 border-b-2", cursor: "nwse-resize", label: "Ridimensiona in basso a destra" },
];

const FITS: ReadonlyArray<{ mode: VideoFitMode; label: string }> = [
  { mode: "fit", label: "Adatta" },
  { mode: "cover", label: "Riempi" },
  { mode: "stretch", label: "Estendi" },
];

function fmtMedia(total: number): string {
  if (!Number.isFinite(total) || total < 0) return "0:00";
  const s = Math.floor(total);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function fitPct(pct: number): CSSProperties {
  return { "--pct": `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties;
}

export function PlayerView() {
  const player = useApp((s) => s.player);
  const closePlayer = useApp((s) => s.closePlayer);
  const paletteOpen = useApp((s) => s.paletteOpen);
  const modal = useApp((s) => s.modal);
  const guideChannel = useApp((s) => s.guideChannel);
  const toast = useApp((s) => s.toast);
  const resume = useApp((s) => s.resume);

  const isTv = isTvDevice();
  const isAndroid = isAndroidDevice();
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);

  const [ctrl, setCtrl] = useState<VideoController | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [attaching, setAttaching] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [buffered, setBuffered] = useState(0);
  const [volumeLevel, setVolumeLevel] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [fit, setFit] = useState<VideoFitMode>("fit");
  const [audioTracks, setAudioTracks] = useState<MediaTrack[]>([]);
  const [subTracks, setSubTracks] = useState<MediaTrack[]>([]);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isFs, setIsFs] = useState(false);
  const [isPip, setIsPip] = useState(false);

  const fsRef = useRef(false);
  const pipRef = useRef(false);
  const prevVolRef = useRef(1);
  const timeRef = useRef(0);
  const seekBusyRef = useRef(false);
  const seekPendingRef = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);
  const showControlsRef = useRef(true);
  const pokeRef = useRef<() => void>(() => {});
  showControlsRef.current = showControls;

  const playerId = player?.id;
  const playerUrl = player?.url;

  // Reset dello stato e apertura dello stream con il player nativo (libmpv).
  useEffect(() => {
    if (!playerId || !playerUrl) return;
    const el = videoRef.current;
    if (!el) return;
    let cancelled = false;
    let controller: VideoController | null = null;
    const unsubs: Array<() => void> = [];

    setAttaching(true);
    setWaiting(true);
    setError(null);
    setPlaying(false);
    setTime(0);
    timeRef.current = 0;
    seekBusyRef.current = false;
    seekPendingRef.current = null;
    setDuration(null);
    setBuffered(0);
    setRate(1);
    setFit("fit");
    setAudioTracks([]);
    setSubTracks([]);
    setTracksOpen(false);
    setShowControls(true);
    setIsPip(false);
    setVolumeLevel(1);
    setMuted(false);
    prevVolRef.current = 1;

    const state = useApp.getState();
    const profileId = state.activeProfileId;
    const item = state.player;
    const saved = profileId && item ? state.resume.find((r) => r.id === item.id) : undefined;
    const startAt = saved && saved.position > 5 && saved.position < saved.duration - 15 ? saved.position : null;
    let knownDuration = 0;

    const refreshMeta = (c: VideoController) => {
      const dur = c.media?.durationSeconds;
      if (typeof dur === "number" && Number.isFinite(dur) && dur > 0) {
        knownDuration = dur;
        setDuration(dur);
      }
      setAudioTracks(c.tracks.filter((t) => t.kind === "audio"));
      setSubTracks(c.tracks.filter((t) => t.kind === "subtitle"));
    };

    (async () => {
      try {
        const client = createTauriVideoClient();
        const c = await client.attach(el, {
          source: { uri: playerUrl, ...(startAt != null ? { startPositionSeconds: startAt } : {}) },
          backend: "tauri",
          backendOptions: {
            tauri: {
              engine: preferredEngine(),
              ...(isAndroidDevice()
                ? {
                    android: {
                      buffer: {
                        minSeconds: 10,
                        maxSeconds: 30,
                        playSeconds: 2,
                        rebufferSeconds: 4,
                        maxBytes: 24 * 1024 * 1024,
                      },
                    },
                  }
                : {}),
            },
          },
          controlRegions: controlsRef.current ? [controlsRef.current] : undefined,
        });
        if (cancelled) {
          void c.destroy().catch(() => {});
          return;
        }
        controller = c;
        setCtrl(c);
        refreshMeta(c);

        let lastMeta = performance.now();
        let lastSave = 0;
        unsubs.push(
          c.on("timeupdate", (e) => {
            if (cancelled) return;
            timeRef.current = e.detail.currentTime;
            setTime(e.detail.currentTime);
            setWaiting(false);
            const now = performance.now();
            if (now - lastMeta > 1000) {
              lastMeta = now;
              refreshMeta(c);
              if (profileId && item && knownDuration > 0 && now - lastSave > 4000) {
                lastSave = now;
                state.recordProgress(profileId, item, e.detail.currentTime, knownDuration);
              }
            }
          }),
        );
        unsubs.push(
          c.on("bufferprogress", (e) => {
            if (!cancelled) setBuffered(e.detail.bufferedAhead);
          }),
        );
        unsubs.push(
          c.on("trackchange", () => {
            if (!cancelled) refreshMeta(c);
          }),
        );
        unsubs.push(
          c.on("error", (e) => {
            if (cancelled) return;
            setError(e.detail?.message || "Errore durante la riproduzione dello stream.");
            setPlaying(false);
            setWaiting(false);
          }),
        );

        // Il layout nativo ha bisogno di un frame per agganciarsi al riquadro del video.
        setAttaching(false);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!cancelled) c.refreshLayout();
          });
        });

        try {
          await c.play();
          if (!cancelled) setPlaying(true);
        } catch (e) {
          if (!cancelled) {
            setError(errText(e));
            setWaiting(false);
          }
        }
      } catch (e) {
        if (cancelled) return;
        setError(errText(e));
        setAttaching(false);
        setWaiting(false);
      }
    })();

    return () => {
      cancelled = true;
      if (profileId && item && knownDuration > 0 && timeRef.current > 0) {
        state.recordProgress(profileId, item, timeRef.current, knownDuration);
      }
      for (const u of unsubs) {
        try {
          u();
        } catch {
          /* ignora */
        }
      }
      setCtrl(null);
      if (controller) void controller.destroy().catch(() => {});
    };
  }, [playerId, playerUrl, reloadKey]);

  const liveChannel = useMemo<Channel | null>(() => {
    if (!player || player.kind !== "live") return null;
    return {
      id: player.id,
      name: player.name,
      group: player.group,
      logo: player.logo,
      url: player.url,
      streamId: player.streamId,
      tvgId: player.tvgId,
    };
  }, [player]);

  // Se il player viene chiuso mentre siamo a schermo intero o in PiP, ripristina la finestra.
  useEffect(() => {
    return () => {
      if (fsRef.current) {
        fsRef.current = false;
        void getCurrentWindow().setFullscreen(false).catch(() => {});
      }
      if (pipRef.current) {
        pipRef.current = false;
        void api.pipExit().catch(() => {});
      }
    };
  }, [playerId]);

  // Rigenera il layout nativo al ridimensionamento della finestra.
  useEffect(() => {
    if (!playerId) return;
    const onResize = () => ctrl?.refreshLayout();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [ctrl, playerId]);

  const togglePlay = useCallback(async () => {
    if (!ctrl) return;
    try {
      if (playing) {
        ctrl.pause();
        setPlaying(false);
      } else {
        setWaiting(true);
        await ctrl.play();
        setPlaying(true);
      }
    } catch (e) {
      setWaiting(false);
      toast("error", errText(e));
    }
  }, [ctrl, playing, toast]);

  const seekTo = useCallback(
    async (sec: number) => {
      if (!ctrl || duration == null || duration <= 0) return;
      const max = Math.max(0, duration - 0.25);
      const t = Math.max(0, Math.min(max, Number.isFinite(sec) ? sec : 0));
      timeRef.current = t;
      setTime(t);
      // Un seek alla volta: con il telecomando le pressioni ravvicinate si
      // accodano e l'ultima posizione richiesta vince, evitando raffiche di
      // seek concorrenti al player nativo.
      seekPendingRef.current = t;
      if (seekBusyRef.current) return;
      seekBusyRef.current = true;
      try {
        while (seekPendingRef.current != null) {
          const target = seekPendingRef.current;
          seekPendingRef.current = null;
          try {
            await ctrl.seek(target);
          } catch (e) {
            if (target === timeRef.current) toast("error", errText(e));
          }
        }
      } finally {
        seekBusyRef.current = false;
      }
    },
    [ctrl, duration, toast],
  );

  const seekBy = useCallback(
    (delta: number) => {
      if (!ctrl || duration == null || duration <= 0) return;
      void seekTo(timeRef.current + delta);
    },
    [ctrl, duration, seekTo],
  );

  const applyVolume = useCallback(
    async (v: number) => {
      const level = Math.max(0, Math.min(1, v));
      setVolumeLevel(level);
      setMuted(level === 0);
      if (level > 0) prevVolRef.current = level;
      if (!ctrl) return;
      try {
        await ctrl.setVolume(level);
      } catch (e) {
        toast("error", errText(e));
      }
    },
    [ctrl, toast],
  );

  const toggleMute = useCallback(() => {
    if (volumeLevel > 0) {
      prevVolRef.current = volumeLevel;
      void applyVolume(0);
    } else {
      void applyVolume(prevVolRef.current || 0.8);
    }
  }, [applyVolume, volumeLevel]);

  const applyRate = useCallback(
    async (r: number) => {
      if (!ctrl) return;
      const prev = rate;
      setRate(r);
      try {
        await ctrl.setPlaybackRate(r);
      } catch (e) {
        setRate(prev);
        toast("error", errText(e));
      }
    },
    [ctrl, rate, toast],
  );

  const applyFit = useCallback(
    async (mode: VideoFitMode) => {
      if (!ctrl) return;
      const prev = fit;
      setFit(mode);
      try {
        await ctrl.setVideoFit(mode);
        ctrl.refreshLayout();
      } catch (e) {
        setFit(prev);
        toast("error", errText(e));
      }
    },
    [ctrl, fit, toast],
  );

  const cycleFit = useCallback(() => {
    // "Riempi" ritaglia il video: il motore GStreamer (Windows) non lo supporta.
    const modes = FITS.filter((f) => f.mode !== "cover" || ctrl?.capabilities.videoFit);
    const i = modes.findIndex((f) => f.mode === fit);
    void applyFit(modes[(i + 1) % modes.length].mode);
  }, [applyFit, ctrl, fit]);

  const chooseTrack = useCallback(
    async (kind: TrackKind, trackId?: string) => {
      if (!ctrl) return;
      try {
        await ctrl.selectTrack(kind, trackId);
        setAudioTracks(ctrl.tracks.filter((t) => t.kind === "audio"));
        setSubTracks(ctrl.tracks.filter((t) => t.kind === "subtitle"));
        if (kind === "subtitle") setTracksOpen(false);
      } catch (e) {
        toast("error", errText(e));
      }
    },
    [ctrl, toast],
  );

  const toggleFullscreen = useCallback(async () => {
    try {
      const next = !fsRef.current;
      await getCurrentWindow().setFullscreen(next);
      fsRef.current = next;
      setIsFs(next);
      // Il passaggio a schermo intero su Windows può richiedere più di un frame.
      window.setTimeout(() => ctrl?.refreshLayout(), 180);
      window.setTimeout(() => ctrl?.refreshLayout(), 600);
    } catch (e) {
      toast("error", errText(e));
    }
  }, [ctrl, toast]);

  const togglePip = useCallback(async () => {
    if (pipRef.current) {
      try {
        await api.pipExit();
        pipRef.current = false;
        setIsPip(false);
        setTracksOpen(false);
        setShowControls(true);
        window.setTimeout(() => ctrl?.refreshLayout(), 60);
        window.setTimeout(() => ctrl?.refreshLayout(), 240);
      } catch (e) {
        toast("error", errText(e));
      }
      return;
    }
    try {
      if (fsRef.current) {
        await getCurrentWindow().setFullscreen(false);
        fsRef.current = false;
        setIsFs(false);
        await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
      await api.pipEnter();
      pipRef.current = true;
      setIsPip(true);
      setTracksOpen(false);
      setShowControls(true);
      window.setTimeout(() => ctrl?.refreshLayout(), 60);
      window.setTimeout(() => ctrl?.refreshLayout(), 240);
    } catch (e) {
      toast("error", errText(e));
    }
  }, [ctrl, toast]);

  const closeFromPip = useCallback(() => {
    const wasPip = pipRef.current;
    pipRef.current = false;
    void (async () => {
      if (wasPip) {
        try {
          await api.pipExit();
        } catch {
          /* la finestra viene comunque ripristinata alla riapertura */
        }
      }
      setIsPip(false);
      closePlayer();
    })();
  }, [closePlayer]);

  const startPipDrag = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (!pipRef.current || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, input, select, a, textarea")) return;
      e.preventDefault();
      void getCurrentWindow().startDragging().catch((err) => toast("error", errText(err)));
    },
    [toast],
  );

  const startPipResize = useCallback(
    (direction: PipResizeDirection, e: ReactMouseEvent<HTMLElement>) => {
      if (!pipRef.current || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      void getCurrentWindow()
        .startResizeDragging(direction)
        .catch((err) => toast("error", errText(err)));
    },
    [toast],
  );

  // I tasti funzione delegano alle callback aggiornate senza ri-registrare i listener.
  const togglePlayRef = useRef(togglePlay);
  const toggleFsRef = useRef(toggleFullscreen);
  const togglePipRef = useRef(togglePip);
  const toggleMuteRef = useRef(toggleMute);
  const seekByRef = useRef(seekBy);
  togglePlayRef.current = togglePlay;
  toggleFsRef.current = toggleFullscreen;
  togglePipRef.current = togglePip;
  toggleMuteRef.current = toggleMute;
  seekByRef.current = seekBy;
  const tracksOpenRef = useRef(false);
  tracksOpenRef.current = tracksOpen;
  const canTracksRef = useRef(false);
  canTracksRef.current = !!ctrl && (audioTracks.length > 0 || subTracks.length > 0);
  const zap = useApp((s) => s.zap);

  useEffect(() => {
    if (!player) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "Escape") {
        if (paletteOpen || modal || guideChannel) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (fsRef.current) void toggleFsRef.current();
        else if (pipRef.current) void togglePipRef.current();
        else closePlayer();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (paletteOpen || modal || guideChannel) return;
      if (isTv && !tracksOpenRef.current) {
        const up = e.key === "ArrowUp" || e.key === "ChannelUp";
        const down = e.key === "ArrowDown" || e.key === "ChannelDown";
        if (up || down) {
          e.preventDefault();
          e.stopImmediatePropagation();
          void zap(up ? 1 : -1);
          return;
        }
      }
      if (isTv && (e.key === "Enter" || e.code === "NumpadEnter" || e.key === "MediaSelect")) {
        const active = document.activeElement as HTMLElement | null;
        const onControl = !!active && active.closest("[data-dpad-scope='player']") && active.matches("button, select, a, input");
        if (!tracksOpenRef.current && (!onControl || !showControlsRef.current)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          pokeRef.current();
          if (canTracksRef.current) setTracksOpen(true);
          return;
        }
      }
      if (isTv && e.key === "MediaRewind") {
        e.preventDefault();
        seekByRef.current(-SKIP_SECONDS);
        return;
      }
      if (isTv && e.key === "MediaFastForward") {
        e.preventDefault();
        seekByRef.current(SKIP_SECONDS);
        return;
      }
      if (e.key === " " || e.code === "Space" || e.key === "Enter" || e.code === "NumpadEnter") {
        if (isTv) {
          if (!showControlsRef.current) {
            e.preventDefault();
            pokeRef.current();
            return;
          }
          const active = document.activeElement as HTMLElement | null;
          if (
            active &&
            active.closest("[data-dpad-scope='player']") &&
            active.matches("button, select, a")
          ) {
            return;
          }
        }
        e.preventDefault();
        void togglePlayRef.current();
      } else if (e.key === "MediaPlayPause" || e.key === "MediaPlay" || e.key === "MediaPause") {
        e.preventDefault();
        void togglePlayRef.current();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        if (!pipRef.current) void toggleFsRef.current();
      } else if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        void togglePipRef.current();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMuteRef.current();
      } else if (
        isTv &&
        !showControlsRef.current &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown")
      ) {
        // Qualsiasi freccia, a controlli nascosti, li riporta in primo piano.
        e.preventDefault();
        pokeRef.current();
      } else if (e.key === "ArrowLeft" || e.code === "ArrowLeft") {
        if (isTv) return;
        e.preventDefault();
        seekByRef.current(-SKIP_SECONDS);
      } else if (e.key === "ArrowRight" || e.code === "ArrowRight") {
        if (isTv) return;
        e.preventDefault();
        seekByRef.current(SKIP_SECONDS);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [player, paletteOpen, modal, guideChannel, closePlayer, zap]);

  // Nasconde i controlli durante la riproduzione dopo qualche secondo di inattività.
  const poke = useCallback(() => {
    setShowControls(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (playing) {
      hideTimer.current = window.setTimeout(() => {
        setShowControls(false);
        setTracksOpen(false);
      }, 3200);
    }
  }, [playing]);
  pokeRef.current = poke;

  useEffect(() => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    if (!playing) {
      setShowControls(true);
      return;
    }
    if (!tracksOpen) poke();
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [playing, tracksOpen, poke]);

  // Sul telecomando il fuoco si sposta sul pulsante di recupero quando compare un errore.
  useEffect(() => {
    if (!isTv || !error) return;
    const timer = window.setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>("[data-dpad-error-primary]");
      el?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [error, isTv, reloadKey]);

  // A fine caricamento sposta il fuoco dal fallback "Chiudi" al pulsante play/pausa,
  // che durante l'attesa è disabilitato e quindi non può essere il fuoco iniziale.
  useEffect(() => {
    if (!isTv || !playerId || attaching || waiting || error) return;
    const root = rootRef.current;
    if (!root) return;
    const play = root.querySelector<HTMLElement>("[data-dpad-autofocus]");
    if (!play || (play as HTMLButtonElement).disabled) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active.closest("[data-dpad-scope='player']") && active !== play) {
      const label = `${active.getAttribute("aria-label") ?? ""} ${active.textContent ?? ""}`;
      if (!/Chiudi/i.test(label)) return;
    }
    const timer = window.setTimeout(() => {
      play.setAttribute("data-dpad-focus", "");
      play.focus({ preventScroll: true });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [attaching, waiting, error, isTv, playerId]);

  // Mantiene visibili i controlli mentre il fuoco si sposta tra i pulsanti del player.
  useEffect(() => {
    if (!isTv || !playerId) return;
    const root = rootRef.current;
    if (!root) return;
    const onFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-dpad-scope='player']")) pokeRef.current();
    };
    root.addEventListener("focusin", onFocus);
    return () => root.removeEventListener("focusin", onFocus);
  }, [isTv, playerId]);

  // Il tasto Indietro del telecomando chiude prima il pannello tracce, se aperto.
  useEffect(() => {
    if (!isTv) return;
    const onBack = (e: Event) => {
      if (tracksOpen) {
        e.preventDefault();
        setTracksOpen(false);
      }
    };
    window.addEventListener("rommat:back", onBack);
    return () => window.removeEventListener("rommat:back", onBack);
  }, [isTv, tracksOpen]);

  if (!player) return null;

  const isLive = player.kind === "live";
  const hasDuration = !isLive && duration != null && duration > 0;
  const pct = hasDuration && duration ? (time / duration) * 100 : 0;
  const bufferedPct = hasDuration && duration ? Math.min(100, ((time + buffered) / duration) * 100) : 0;
  const fitInfo = FITS.find((f) => f.mode === fit) ?? FITS[0];
  const FitIcon = fit === "cover" ? Crop : fit === "stretch" ? MoveHorizontal : Scan;
  const busy = attaching || waiting;
  const noTracks = audioTracks.length === 0 && subTracks.length === 0;
  const anySubSelected = subTracks.some((t) => t.selected);

  return (
    <div
      ref={rootRef}
      data-dpad-scope="player"
      className={cx("fixed inset-0 z-[50] flex flex-col text-white", isPip ? "bg-black" : "bg-[#07070c]")}
    >
      <div className={cx("min-h-0 flex-1", !isPip && "flex flex-col", !isPip && !isTv && "lg:flex-row")}>
        {/* Area video */}
        <section
          ref={stageRef}
          onMouseMove={poke}
          onTouchStart={poke}
          onMouseDown={startPipDrag}
          className={cx(
            "relative overflow-hidden bg-black",
            isPip ? "h-full w-full" : "min-h-[46vh] flex-1 lg:min-h-0",
            !showControls && playing && "cursor-none",
          )}
        >
          <video ref={videoRef} className="absolute inset-0 h-full w-full bg-black object-contain" playsInline />

          {/* Overlay controlli (registrato come control region del player nativo) */}
          <div
            ref={controlsRef}
            className={cx(
              "absolute inset-0 z-[2] transition-opacity duration-300",
              showControls || !playing ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          >
            {isPip && (
              <div className="pointer-events-none absolute inset-0 z-[3] flex flex-col justify-between">
                {/* Barra PiP: trascina la finestra trascinando il riquadro */}
                <div className="pointer-events-auto flex items-center gap-1.5 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-2.5 pb-7 pt-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 text-white/90">
                    <GripHorizontal className="h-4 w-4 shrink-0 text-white/55" />
                    <span className="truncate text-[11.5px] font-bold tracking-tight drop-shadow">{player.name}</span>
                    {isLive && (
                      <span className="ml-0.5 flex shrink-0 items-center gap-1 rounded-full border border-red-400/30 bg-red-500/15 px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.12em] text-red-200">
                        <span className="h-1 w-1 animate-pulse rounded-full bg-red-400" /> Live
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void togglePip()}
                    title="Torna al player (P)"
                    aria-label="Torna al player"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-black/40 text-white/85 backdrop-blur transition hover:bg-white/15 hover:text-white"
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={closeFromPip}
                    title="Chiudi player"
                    aria-label="Chiudi player"
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-black/40 text-white/85 backdrop-blur transition hover:bg-red-500/30 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Stato PiP: errore, apertura/buffering, pausa */}
                {error ? (
                  <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 px-5 text-center backdrop-blur-sm">
                    <div className="grid h-9 w-9 place-items-center rounded-xl border border-red-400/25 bg-red-400/10 text-red-300">
                      <AlertTriangle className="h-4 w-4" />
                    </div>
                    <div className="text-[12.5px] font-bold text-white">Impossibile riprodurre lo stream</div>
                    <p className="line-clamp-2 max-w-[360px] break-words text-[10.5px] leading-snug text-mute">{error}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setReloadKey((k) => k + 1)}
                        className="btn-gold inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11.5px] font-semibold"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Riprova
                      </button>
                      <button
                        type="button"
                        onClick={closeFromPip}
                        className="rounded-lg border border-white/10 bg-white/[.06] px-3 py-2 text-[11.5px] font-medium text-white/85 transition hover:bg-white/[.12]"
                      >
                        Chiudi
                      </button>
                    </div>
                  </div>
                ) : busy ? (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/35">
                    <span className="h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-gold" />
                    <span className="text-[10.5px] font-medium text-white/75">
                      {attaching ? "Apro lo stream…" : "In buffering…"}
                    </span>
                  </div>
                ) : !playing ? (
                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    title="Riprendi (Spazio)"
                    aria-label="Riprendi riproduzione"
                    className="pointer-events-auto absolute left-1/2 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-gold/40 bg-black/55 text-gold shadow-[0_8px_28px_rgba(0,0,0,0.6)] backdrop-blur-md transition hover:scale-105 hover:bg-black/70"
                  >
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  </button>
                ) : null}

                {/* Comandi PiP compatti */}
                <div className="pointer-events-auto bg-gradient-to-t from-black/90 via-black/55 to-transparent px-2.5 pb-2 pt-9">
                  {!isLive && hasDuration && (
                    <input
                      type="range"
                      min={0}
                      max={duration ?? 0}
                      step={0.5}
                      value={Math.min(time, duration ?? 0)}
                      onChange={(e) => void seekTo(Number(e.target.value))}
                      style={fitPct(pct)}
                      aria-label="Posizione di riproduzione"
                      className="rommat-range mb-1.5 w-full"
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void togglePlay()}
                      disabled={busy}
                      title={playing ? "Pausa (Spazio)" : "Riprendi (Spazio)"}
                      aria-label={playing ? "Pausa" : "Riprendi"}
                      className="btn-gold grid h-8 w-8 shrink-0 place-items-center rounded-full transition hover:scale-[1.04] disabled:cursor-not-allowed"
                    >
                      {playing ? <Pause className="h-3.5 w-3.5 fill-ink" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-ink" />}
                    </button>
                    {hasDuration && (
                      <>
                        <button
                          type="button"
                          onClick={() => seekBy(-SKIP_SECONDS)}
                          title={`Indietro di ${SKIP_SECONDS} secondi (←)`}
                          aria-label={`Indietro di ${SKIP_SECONDS} secondi`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[.06] text-white/85 transition hover:bg-white/[.14] hover:text-white"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => seekBy(SKIP_SECONDS)}
                          title={`Avanti di ${SKIP_SECONDS} secondi (→)`}
                          aria-label={`Avanti di ${SKIP_SECONDS} secondi`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[.06] text-white/85 transition hover:bg-white/[.14] hover:text-white"
                        >
                          <RotateCw className="h-4 w-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={toggleMute}
                      title={muted || volumeLevel === 0 ? "Attiva audio (M)" : "Muta (M)"}
                      aria-label={muted || volumeLevel === 0 ? "Attiva audio" : "Muta"}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[.06] text-white/85 transition hover:bg-white/[.14] hover:text-white"
                    >
                      {muted || volumeLevel === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                    <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium tabular-nums text-white/75">
                      {isLive
                        ? "Diretta TV · trascina per spostare"
                        : hasDuration
                          ? `${fmtMedia(time)} / ${fmtMedia(duration ?? 0)}`
                          : "Trascina per spostare"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className={isPip ? "hidden" : "contents"}>
            {/* Barra superiore */}
            <div className="pointer-events-auto flex items-start gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-4 pb-10 pt-4">
              <button
                type="button"
                onClick={closePlayer}
                title="Chiudi player (Esc)"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-black/45 px-3 py-2 text-[12.5px] font-semibold text-white/90 backdrop-blur transition hover:border-white/25 hover:bg-black/65 hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" /> Chiudi
              </button>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="truncate text-[15px] font-bold tracking-tight drop-shadow">{player.name}</div>
                <div className="mt-0.5 truncate text-[11.5px] text-white/65">
                  {player.kind === "live" ? player.group || "Canale Live" : player.kind === "movie" ? "Film · On demand" : player.subtitle || "Serie TV"}
                </div>
              </div>
              {isLive && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-red-200 backdrop-blur">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" /> Live
                </span>
              )}
            </div>

            {/* Stato: apertura, buffering, errore */}
            {error ? (
              <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
                <div className="w-full max-w-[440px] rounded-3xl border border-red-400/20 bg-[#120d10]/95 p-6 text-center shadow-2xl">
                  <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-red-400/25 bg-red-400/10 text-red-300">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="mt-3 text-[15px] font-bold text-white">Impossibile riprodurre lo stream</div>
                  <p className="mt-1.5 break-words text-[12.5px] leading-relaxed text-mute">{error}</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      data-dpad-error-primary="true"
                      className="btn-gold inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
                    >
                      <RotateCcw className="h-4 w-4" /> Riprova
                    </button>
                    <button
                      type="button"
                      onClick={closePlayer}
                      className="rounded-xl border border-white/10 bg-white/[.05] px-4 py-2.5 text-[13px] font-medium text-white/85 transition hover:bg-white/[.1]"
                    >
                      Chiudi player
                    </button>
                  </div>
                </div>
              </div>
            ) : busy ? (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40">
                <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/15 border-t-gold" />
                <span className="text-[12.5px] font-medium text-white/75">
                  {attaching ? "Apro lo stream…" : "In buffering…"}
                </span>
              </div>
            ) : !playing ? (
              <button
                type="button"
                onClick={() => void togglePlay()}
                title="Riprendi (Spazio)"
                aria-label="Riprendi riproduzione"
                className="pointer-events-auto absolute left-1/2 top-1/2 grid h-[74px] w-[74px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-gold/40 bg-black/50 text-gold shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur-md transition hover:scale-105 hover:bg-black/65"
              >
                <Play className="ml-1 h-8 w-8 fill-current" />
              </button>
            ) : null}

            {/* Barra inferiore */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 pb-4 pt-12">
              <div className="pointer-events-auto">
                {!isLive && (
                  <div className="mb-3 flex items-center gap-3">
                    <span className="w-14 shrink-0 text-right text-[11.5px] tabular-nums text-white/85">{fmtMedia(time)}</span>
                    <div className="relative min-w-0 flex-1">
                      <div
                        className="pointer-events-none absolute left-0 top-1/2 h-[5px] -translate-y-1/2 rounded-full bg-white/25"
                        style={{ width: `${bufferedPct}%` }}
                      />
                      <input
                        type="range"
                        min={0}
                        max={duration ?? 0}
                        step={0.5}
                        value={hasDuration ? Math.min(time, duration ?? 0) : 0}
                        disabled={!hasDuration}
                        onChange={(e) => void seekTo(Number(e.target.value))}
                        style={fitPct(pct)}
                        aria-label="Posizione di riproduzione"
                        className="rommat-range relative w-full"
                      />
                    </div>
                    <span className="w-14 shrink-0 text-[11.5px] tabular-nums text-white/65">{hasDuration ? fmtMedia(duration ?? 0) : "—:—"}</span>
                  </div>
                )}

                <div className="relative flex flex-wrap items-center gap-x-2 gap-y-2">
                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    disabled={busy}
                    data-dpad-autofocus={isTv ? "true" : undefined}
                    title={playing ? "Pausa (Spazio)" : "Riprendi (Spazio)"}
                    aria-label={playing ? "Pausa" : "Riprendi"}
                    className="btn-gold grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:scale-[1.04] disabled:cursor-not-allowed"
                  >
                    {playing ? <Pause className="h-5 w-5 fill-ink" /> : <Play className="ml-0.5 h-5 w-5 fill-ink" />}
                  </button>

                  {hasDuration && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => seekBy(-SKIP_SECONDS)}
                        title={`Indietro di ${SKIP_SECONDS} secondi (←)`}
                        aria-label={`Indietro di ${SKIP_SECONDS} secondi`}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.05] text-white/85 transition hover:bg-white/[.12] hover:text-white"
                      >
                        <RotateCcw className="h-[18px] w-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => seekBy(SKIP_SECONDS)}
                        title={`Avanti di ${SKIP_SECONDS} secondi (→)`}
                        aria-label={`Avanti di ${SKIP_SECONDS} secondi`}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.05] text-white/85 transition hover:bg-white/[.12] hover:text-white"
                      >
                        <RotateCw className="h-[18px] w-[18px]" />
                      </button>
                    </div>
                  )}

                  {isLive && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.06] px-2.5 py-1.5 text-[11px] font-semibold text-white/85">
                      <Radio className="h-3.5 w-3.5 text-red-300" /> Diretta TV
                    </span>
                  )}

                  {!isTv && <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleMute}
                      title={muted || volumeLevel === 0 ? "Attiva audio (M)" : "Muta (M)"}
                      aria-label={muted || volumeLevel === 0 ? "Attiva audio" : "Muta"}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.05] text-white/85 transition hover:bg-white/[.12] hover:text-white"
                    >
                      {muted || volumeLevel === 0 ? <VolumeX className="h-[18px] w-[18px]" /> : <Volume2 className="h-[18px] w-[18px]" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={muted ? 0 : volumeLevel}
                      onChange={(e) => void applyVolume(Number(e.target.value))}
                      style={fitPct((muted ? 0 : volumeLevel) * 100)}
                      aria-label="Volume"
                      className="rommat-range w-20 sm:w-28"
                    />
                  </div>}

                  <div className="ml-auto flex items-center gap-1.5">
                    {ctrl?.capabilities.playbackRate && (
                      <select
                        value={rate}
                        onChange={(e) => void applyRate(Number(e.target.value))}
                        title="Velocità di riproduzione"
                        aria-label="Velocità di riproduzione"
                        className="h-10 rounded-xl border border-white/[.08] bg-white/[.05] px-2.5 text-[12px] font-semibold tabular-nums text-white/90 outline-none transition hover:bg-white/[.12]"
                      >
                        {RATES.map((r) => (
                          <option key={r} value={r} className="bg-[#0e0e0e] text-white">
                            {r}×
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      onClick={cycleFit}
                      disabled={!ctrl}
                      title={ctrl?.capabilities.videoFit ? "Formato video: adatta, riempi o estendi" : "Formato video: adatta o estendi"}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[.08] bg-white/[.05] px-3 text-[12px] font-semibold text-white/85 transition hover:bg-white/[.12] hover:text-white disabled:opacity-40"
                    >
                      <FitIcon className="h-4 w-4" />
                      <span className="hidden md:inline">{fitInfo.label}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTracksOpen((v) => !v)}
                      disabled={!ctrl || noTracks}
                      title="Audio e sottotitoli"
                      aria-label="Audio e sottotitoli"
                      aria-expanded={tracksOpen}
                      className={cx(
                        "relative inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-[12px] font-semibold transition disabled:opacity-40",
                        tracksOpen
                          ? "border-gold/40 bg-gold/[.14] text-gold2"
                          : "border-white/[.08] bg-white/[.05] text-white/85 hover:bg-white/[.12] hover:text-white",
                      )}
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      <span className="hidden lg:inline">Tracce</span>
                      {(audioTracks.length > 1 || subTracks.length > 0) && (
                        <span className="rounded-md bg-white/10 px-1 text-[10px] tabular-nums">
                          {audioTracks.length + subTracks.length}
                        </span>
                      )}
                    </button>

                    {!isAndroid && (
                      <button
                        type="button"
                        onClick={() => void togglePip()}
                        title="Picture-in-picture (P)"
                        aria-label="Picture-in-picture"
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.05] text-white/85 transition hover:bg-white/[.12] hover:text-white"
                      >
                        <PictureInPicture2 className="h-[18px] w-[18px]" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      title={isFs ? "Esci da schermo intero (F)" : "Schermo intero (F)"}
                      aria-label={isFs ? "Esci da schermo intero" : "Schermo intero"}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.05] text-white/85 transition hover:bg-white/[.12] hover:text-white"
                    >
                      {isFs ? <Minimize className="h-[18px] w-[18px]" /> : <Maximize className="h-[18px] w-[18px]" />}
                    </button>
                  </div>

                  {tracksOpen && ctrl && (
                    <div className="absolute bottom-[52px] right-0 z-10 max-h-[56vh] w-[280px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-2xl border border-white/10 bg-[#0b0b0b]/97 p-2 shadow-[0_30px_80px_rgba(0,0,0,0.8)] backdrop-blur-2xl">
                      <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-mute/55">Audio</div>
                      {audioTracks.length === 0 ? (
                        <div className="px-2.5 pb-2 text-[12px] text-mute/60">Nessuna traccia audio selezionabile.</div>
                      ) : (
                        audioTracks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void chooseTrack("audio", t.id)}
                            className={cx(
                              "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition",
                              t.selected ? "bg-gold/[.14] text-gold2" : "text-white/85 hover:bg-white/[.06]",
                            )}
                          >
                            <span className={cx("h-2 w-2 shrink-0 rounded-full", t.selected ? "bg-gold" : "bg-white/15")} />
                            <span className="min-w-0 flex-1 truncate">
                              {t.label || t.language || `Traccia ${t.streamIndex + 1}`}
                            </span>
                            {t.channels ? <span className="shrink-0 text-[10px] text-mute/55">{t.channels}ch</span> : null}
                          </button>
                        ))
                      )}

                      <div className="mt-1 border-t border-white/[.07] px-2.5 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.2em] text-mute/55">
                        Sottotitoli
                      </div>
                      <button
                        type="button"
                        onClick={() => void chooseTrack("subtitle", undefined)}
                        className={cx(
                          "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition",
                          !anySubSelected ? "bg-gold/[.14] text-gold2" : "text-white/85 hover:bg-white/[.06]",
                        )}
                      >
                        <span className={cx("h-2 w-2 shrink-0 rounded-full", !anySubSelected ? "bg-gold" : "bg-white/15")} />
                        Disattivati
                      </button>
                      {subTracks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void chooseTrack("subtitle", t.id)}
                          className={cx(
                            "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition",
                            t.selected ? "bg-gold/[.14] text-gold2" : "text-white/85 hover:bg-white/[.06]",
                          )}
                        >
                          <span className={cx("h-2 w-2 shrink-0 rounded-full", t.selected ? "bg-gold" : "bg-white/15")} />
                          <span className="min-w-0 flex-1 truncate">{t.label || t.language || `Sottotitoli ${t.streamIndex + 1}`}</span>
                          {t.language && <span className="shrink-0 text-[10px] uppercase text-mute/55">{t.language}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>
            {isPip && (
              <div className="pointer-events-none absolute inset-0 z-[6]">
                {PIP_RESIZE_HANDLES.map(({ direction, className, mark, cursor, label }) => (
                  <div
                    key={direction}
                    role="presentation"
                    aria-label={label}
                    title={label}
                    onMouseDown={(e) => startPipResize(direction, e)}
                    className={cx("pointer-events-auto absolute", className)}
                    style={{ cursor }}
                  >
                    <span className={cx("pointer-events-none absolute h-2.5 w-2.5 border-white/45", mark)} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Pannello informazioni: nascosto su TV, a schermo intero e in PiP */}
        {!isTv && !isFs && !isPip && (
          <aside className="no-scrollbar flex max-h-[42vh] w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-white/[.07] bg-[#0b0b13] px-5 py-5 lg:max-h-none lg:w-[360px] lg:border-l lg:border-t-0">
          <div className="flex items-center gap-3.5">
            <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/[.08] bg-gradient-to-br from-white/[.07] to-transparent p-1.5">
              <Art src={player.logo} name={player.name} seed={player.id} fit="contain" textClass="text-[15px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-gold/80">
                {player.kind === "live" ? "Canale Live" : player.kind === "movie" ? "Film" : "Episodio"}
              </div>
              <div className="mt-1 line-clamp-2 text-[17px] font-bold leading-tight tracking-tight text-white" title={player.name}>
                {player.name}
              </div>
              {player.kind === "episode" && player.subtitle && (
                <div className="mt-1 text-[11.5px] leading-snug text-mute">{player.subtitle}</div>
              )}
              {player.kind !== "episode" && player.group && (
                <div className="mt-1 truncate text-[11.5px] text-mute">{player.group}</div>
              )}
            </div>
          </div>

          {isLive && liveChannel ? (
            <>
              <NowOnAir ch={liveChannel} />
              <div className="overflow-hidden rounded-2xl border border-white/[.07] bg-white/[.02]">
                <div className="flex items-center justify-between border-b border-white/[.06] px-3.5 py-2.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-mute/70">Palinsesto di oggi</span>
                </div>
                <EpgSchedule ch={liveChannel} dense />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {player.year && <span className="rounded-lg border border-white/10 bg-white/[.05] px-2.5 py-1 text-[11px] font-semibold text-white/85">{player.year}</span>}
                {player.rating && (
                  <span className="rounded-lg border border-gold/25 bg-gold/[.1] px-2.5 py-1 text-[11px] font-semibold text-gold2">
                    ★ {player.rating}
                  </span>
                )}
                {player.group && player.kind === "episode" && (
                  <span className="rounded-lg border border-white/10 bg-white/[.05] px-2.5 py-1 text-[11px] font-semibold text-white/75">{player.group}</span>
                )}
                {!isLive && duration != null && duration > 0 && (
                  <span className="rounded-lg border border-white/10 bg-white/[.05] px-2.5 py-1 text-[11px] font-semibold text-white/75">{fmtMedia(duration)}</span>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-mute/70">Trama</div>
                <p className="text-[12.5px] leading-relaxed text-white/75">
                  {player.plot?.trim() ? player.plot : "Nessuna descrizione disponibile per questo titolo."}
                </p>
              </div>
            </>
          )}

          <div className="mt-auto rounded-2xl border border-white/[.06] bg-white/[.02] px-3.5 py-3 text-[11px] leading-relaxed text-mute/70">
            <span className="font-semibold text-white/75">Scorciatoie:</span> Spazio pausa/riprendi · F schermo intero · P
            picture-in-picture · M audio{isLive ? "" : " · ←/→ indietro/avanti di 15 secondi"} · Esc chiudi{isLive ? "" : " · trascina la barra per spostarti"}.
          </div>
          </aside>
        )}
      </div>
    </div>
  );
}
