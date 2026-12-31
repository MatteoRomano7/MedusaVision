/** Rilevamento piattaforma per il supporto TV/telecomando. */

export function isAndroidDevice(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

export function isTvDevice(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Android|AFT[A-Z]|GoogleTV|SmartTV|BRAVIA/i.test(navigator.userAgent)
  );
}

/** Backend video nativo: Media3 su Android, GStreamer su Windows, libmpv altrove. */
export function preferredEngine(): "media3" | "mpv" | "gstreamer" {
  if (isAndroidDevice()) return "media3";
  if (typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent)) return "gstreamer";
  return "mpv";
}

export function isMacDevice(): boolean {
  if (typeof navigator === "undefined" || isAndroidDevice()) return false;
  return /Mac/i.test(navigator.platform || navigator.userAgent) && !/iPhone|iPad/i.test(navigator.userAgent);
}

/** Etichetta della scorciatoia della palette comandi: ⌘K su Mac, Ctrl K altrove. */
export function paletteShortcutLabel(): string {
  return isMacDevice() ? "⌘ K" : "Ctrl K";
}
