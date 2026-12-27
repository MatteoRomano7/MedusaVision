import { useEffect, useRef } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { useApp } from "./store";
import { api } from "./api";
import { isTvDevice } from "./tv";

/**
 * Navigazione D-pad / telecomando per Android TV (Fire TV).
 *
 * - Il focus è gestito in modo spaziale con le frecce del telecomando.
 * - Il tasto Indietro chiude, nell'ordine: modali, tavolozza, guida, player,
 *   dettaglio serie, poi torna alla Panoramica e infine chiude l'app.
 * - Il focus visibile è applicato solo sul dispositivo TV: il desktop resta invariato.
 */

const FOCUSABLE = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

type Direction = "up" | "down" | "left" | "right";

interface Scope {
  el: HTMLElement;
  modal: boolean;
}

function isVisible(el: HTMLElement): boolean {
  if (el.hasAttribute("data-dpad-skip") || el.closest("[data-dpad-skip]")) return false;
  if (el.closest("[aria-hidden='true'], [inert]")) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  let node: HTMLElement | null = el;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (Number.parseFloat(style.opacity || "1") < 0.08) return false;
    node = node.parentElement;
  }
  return true;
}

function focusables(scope: HTMLElement): HTMLElement[] {
  return Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isVisible);
}

function activeScope(): Scope | null {
  const st = useApp.getState();
  if (st.modal) {
    const el = document.querySelector<HTMLElement>("[data-dpad-scope='profile-modal']");
    if (el) return { el, modal: true };
  }
  if (st.guideChannel) {
    const el = document.querySelector<HTMLElement>("[data-dpad-scope='guide-drawer']");
    if (el) return { el, modal: true };
  }
  if (st.player) {
    const el = document.querySelector<HTMLElement>("[data-dpad-scope='player']");
    if (el) return { el, modal: false };
  }
  const root = document.querySelector<HTMLElement>("[data-dpad-scope='app']");
  return root ? { el: root, modal: false } : null;
}

function markFocus(el: HTMLElement | null): void {
  // Attributo dati anziché classe: React riscrive className quando cambia lo stato
  // attivo (es. voce della sidebar), ma non rimuove gli attributi extra.
  for (const old of document.querySelectorAll<HTMLElement>("[data-dpad-focus]")) {
    if (old !== el) old.removeAttribute("data-dpad-focus");
  }
  if (el && el.matches(FOCUSABLE)) el.setAttribute("data-dpad-focus", "");
}

function focusEl(el: HTMLElement): void {
  markFocus(el);
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
  // La griglia virtualizzata può montare nuove righe dopo lo scroll: si ripete al frame dopo.
  requestAnimationFrame(() => {
    if (document.activeElement === el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}

function intervalGap(a1: number, a2: number, b1: number, b2: number): number {
  if (a2 < b1) return b1 - a2;
  if (a1 > b2) return a1 - b2;
  return 0;
}

function moveFocus(scope: HTMLElement, dir: Direction): boolean {
  const list = focusables(scope);
  if (list.length === 0) return false;

  let current = document.activeElement as HTMLElement | null;
  if (!current || !scope.contains(current) || !list.includes(current)) {
    // Preferisce un campo di input nei modali, il controllo principale nel player,
    // altrimenti il primo elemento utile.
    const firstInput = scope.matches("[data-dpad-scope='profile-modal']")
      ? list.find((el) => el.matches("input, select, textarea"))
      : undefined;
    const preferred = scope.matches("[data-dpad-scope='player']")
      ? list.find((el) => el.hasAttribute("data-dpad-autofocus"))
      : undefined;
    focusEl(firstInput ?? preferred ?? list[0]);
    return true;
  }

  const cr = current.getBoundingClientRect();
  let best: { el: HTMLElement; score: number } | null = null;
  const tolerance = 6;

  for (const candidate of list) {
    if (candidate === current) continue;
    const r = candidate.getBoundingClientRect();
    let primary = 0;
    let secondary = 0;

    if (dir === "right") {
      if (r.left < cr.right - tolerance) continue;
      primary = Math.max(0, r.left - cr.right);
      secondary = intervalGap(r.top, r.bottom, cr.top, cr.bottom);
    } else if (dir === "left") {
      if (r.right > cr.left + tolerance) continue;
      primary = Math.max(0, cr.left - r.right);
      secondary = intervalGap(r.top, r.bottom, cr.top, cr.bottom);
    } else if (dir === "down") {
      if (r.top < cr.bottom - tolerance) continue;
      primary = Math.max(0, r.top - cr.bottom);
      secondary = intervalGap(r.left, r.right, cr.left, cr.right);
    } else {
      if (r.bottom > cr.top + tolerance) continue;
      primary = Math.max(0, cr.top - r.bottom);
      secondary = intervalGap(r.left, r.right, cr.left, cr.right);
    }

    const score = primary + secondary * 2.4;
    if (!best || score < best.score) best = { el: candidate, score };
  }

  if (!best) return false;
  focusEl(best.el);
  return true;
}

async function handleBack(): Promise<void> {
  const st = useApp.getState();
  if (st.modal) {
    st.setModal(null);
    return;
  }
  if (st.paletteOpen) {
    st.setPalette(false);
    return;
  }
  if (st.guideChannel) {
    st.closeGuide();
    return;
  }
  if (st.player) {
    // Il player può intercettare il Back (es. per chiudere il pannello tracce).
    const ev = new Event("rommat:back", { cancelable: true });
    if (window.dispatchEvent(ev)) st.closePlayer();
    return;
  }
  if (st.view === "series" && st.seriesDetail) {
    st.closeSeries();
    return;
  }
  if (st.view !== "home") {
    st.setView("home");
    return;
  }
  try {
    await api.quitApp();
  } catch {
    // Se il comando nativo non è disponibile, Android gestisce il Back di sistema.
  }
}

export function useTvNavigation(): void {
  const ready = useApp((s) => s.ready);
  const view = useApp((s) => s.view);
  const modal = useApp((s) => s.modal);
  const guideChannel = useApp((s) => s.guideChannel);
  const seriesDetail = useApp((s) => s.seriesDetail);
  const activeProfileId = useApp((s) => s.activeProfileId);
  const player = useApp((s) => s.player);
  const paletteOpen = useApp((s) => s.paletteOpen);
  const focusBeforePlayer = useRef<HTMLElement | null>(null);
  const prevPlayer = useRef(false);

  // Eventi di focus, frecce e tasto Indietro: registrati una sola volta.
  useEffect(() => {
    if (!isTvDevice()) return;

    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && typeof el.matches === "function") {
        markFocus(el);
        if (!el.closest("[data-dpad-scope='player']")) focusBeforePlayer.current = el;
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && typeof el.removeAttribute === "function") el.removeAttribute("data-dpad-focus");
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const st = useApp.getState();
      if (!st.ready) return;
      // La tavolozza gestisce le proprie frecce; i tasti del player sono gestiti
      // da PlayerView (che lascia passare le frecce quando i controlli sono visibili).
      if (st.paletteOpen) return;

      const target = e.target as HTMLElement | null;
      // I cursori (slider) mantengono il comportamento nativo con le frecce.
      if (target && target instanceof HTMLInputElement && target.type === "range") return;

      const dir: Direction | null =
        e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : e.key === "ArrowLeft" ? "left" : e.key === "ArrowRight" ? "right" : null;
      if (!dir) return;

      const scope = activeScope();
      if (!scope) return;
      e.preventDefault();
      e.stopPropagation();
      // Se non c'è un elemento successivo, il tasto viene comunque consumato per evitare scroll indesiderati.
      moveFocus(scope.el, dir);
    };

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("keydown", onKeyDown);

    let disposed = false;
    let listener: Awaited<ReturnType<typeof onBackButtonPress>> | undefined;
    void onBackButtonPress(() => {
      void handleBack();
    })
      .then((registered) => {
        if (disposed) void registered.unregister();
        else listener = registered;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      void listener?.unregister();
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Porta il focus nella vista o nel modale appena aperti.
  useEffect(() => {
    if (!ready || !isTvDevice()) return;
    const scope = activeScope();
    if (!scope) return;
    const closingPlayer = prevPlayer.current && !player;
    prevPlayer.current = !!player;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const isModal = scope.modal;
      const list = focusables(scope.el);
      if (list.length === 0) return;
      const current = document.activeElement as HTMLElement | null;
      if (current && scope.el.contains(current) && isVisible(current)) {
        markFocus(current);
        return;
      }
      if (
        closingPlayer &&
        focusBeforePlayer.current &&
        document.contains(focusBeforePlayer.current) &&
        isVisible(focusBeforePlayer.current)
      ) {
        focusEl(focusBeforePlayer.current);
        return;
      }
      const main = scope.el.querySelector<HTMLElement>("[data-dpad-scope='main']");
      const mainList = !isModal && main ? focusables(main) : [];
      const pool = mainList.length > 0 ? mainList : list;
      const preferred =
        pool.find((el) => el.hasAttribute("data-dpad-autofocus")) ??
        (isModal ? list.find((el) => el.matches("input, select, textarea")) : undefined) ??
        pool[0];
      if (preferred) focusEl(preferred);
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ready, view, modal, guideChannel, seriesDetail, activeProfileId, player, paletteOpen]);
}
