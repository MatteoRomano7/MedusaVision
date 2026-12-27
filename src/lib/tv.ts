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

/** Backend video nativo: Media3 su Android, libmpv sul desktop. */
export function preferredEngine(): "media3" | "mpv" {
  return isAndroidDevice() ? "media3" : "mpv";
}
