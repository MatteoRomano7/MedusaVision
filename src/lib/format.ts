import clsx, { type ClassValue } from "clsx";
import type { EpgProgram, Playlist } from "./types";

export const cx = (...inputs: ClassValue[]) => clsx(inputs);

export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Categorie per adulti da non mostrare mai nell'interfaccia. */
export function isHiddenGroup(group?: string | null): boolean {
  return fold(group ?? "").includes("xxx");
}

export interface HiddenContent {
  live: Playlist["live"];
  movies: Playlist["movies"];
  series: Playlist["series"];
}

export const EMPTY_HIDDEN: HiddenContent = { live: [], movies: [], series: [] };

/** Separa il catalogo visibile dai contenuti delle categorie XXX (protetti da PIN). */
export function splitPlaylist(pl: Playlist | null): { visible: Playlist | null; hidden: HiddenContent } {
  if (!pl) return { visible: pl, hidden: EMPTY_HIDDEN };
  const hid = (x: { group: string }) => isHiddenGroup(x.group);
  const keep = (x: { group: string }) => !hid(x);
  return {
    visible: { ...pl, live: pl.live.filter(keep), movies: pl.movies.filter(keep), series: pl.series.filter(keep) },
    hidden: { live: pl.live.filter(hid), movies: pl.movies.filter(hid), series: pl.series.filter(hid) },
  };
}

/** Codice per sbloccare le categorie nascoste. */
export const HIDDEN_PIN = "1408";

/** Posizione di riproduzione come m:ss oppure h:mm:ss. */
export function fmtPosition(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function fmtClock(sec: number): string {
  return new Date(sec * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
}

export function fmtDate(sec: number): string {
  return new Date(sec * 1000).toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDayLabel(sec: number): string {
  const d = new Date(sec * 1000);
  const n = new Date();
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const diff = Math.round((a - b) / 86_400_000);
  if (diff === 0) return "Oggi";
  if (diff === 1) return "Domani";
  if (diff === -1) return "Ieri";
  const label = d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Normalizza una durata fornita dal portale (secondi, minuti, "HH:MM:SS", "MM:SS",
 * "1h 45m", "105 min") in un testo leggibile, oppure null se non è attendibile.
 */
export function normalizeDuration(raw?: string | number | null): string | null {
  if (raw == null) return null;
  const text = String(raw).trim().toLowerCase();
  if (!text) return null;
  let seconds = NaN;
  const clock = text.match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  const hm = text.match(/^(?:(\d+)\s*h(?:ours?|r)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/);
  if (clock) {
    seconds = clock[3] != null ? +clock[1] * 3600 + +clock[2] * 60 + +clock[3] : +clock[1] * 60 + +clock[2];
  } else if (/^\d+(\.\d+)?$/.test(text)) {
    const n = parseFloat(text);
    // Valori molto grandi sono secondi (o millisecondi); i piccoli sono minuti.
    seconds = n >= 100000 ? n / 1000 : n > 600 ? n : n * 60;
  } else if (hm && (hm[1] || hm[2])) {
    seconds = (+(hm[1] ?? 0)) * 3600 + (+(hm[2] ?? 0)) * 60;
  }
  if (!Number.isFinite(seconds) || seconds < 60 || seconds > 24 * 3600) return null;
  return fmtDuration(seconds);
}

export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  const total = Math.round(s / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function fmtRemaining(end: number, now: number): string {
  const s = Math.max(0, end - now);
  if (s < 60) return "in chiusura";
  return `${Math.max(1, Math.round(s / 60))} min rimanenti`;
}

export function initials(name: string): string {
  const parts = name
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .split(/[\s\-_.|]+/)
    .filter(Boolean);
  if (parts.length === 0) return "TV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function currentProgram(list: EpgProgram[] | undefined, now: number): EpgProgram | null {
  if (!list) return null;
  for (const p of list) if (p.start <= now && p.end > now) return p;
  return null;
}

export function nextProgram(list: EpgProgram[] | undefined, now: number): EpgProgram | null {
  if (!list) return null;
  for (const p of list) if (p.start > now) return p;
  return null;
}

export function programProgress(p: EpgProgram, now: number): number {
  const total = p.end - p.start;
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, ((now - p.start) / total) * 100));
}

const PALETTES = [
  ["#3b2f63", "#7c5cff"],
  ["#3d2a1e", "#e8e8e8"],
  ["#153a3a", "#3dd6c6"],
  ["#3a1f33", "#f472b6"],
  ["#1e2f52", "#60a5fa"],
  ["#2c3a1c", "#a3e635"],
  ["#3a2626", "#fb7185"],
  ["#2a2a3f", "#a5b4fc"],
];

export function paletteFor(seed: string): [string, string] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length] as [string, string];
}

export function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function lsSet(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignora quota/storage non disponibile
  }
}

export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password || u.username) {
      u.username = "•••";
      u.password = "";
    }
    return u.origin + "/…" + u.pathname.slice(-4);
  } catch {
    return "•••";
  }
}
