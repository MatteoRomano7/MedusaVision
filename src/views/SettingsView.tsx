import { useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Command,
  Download,
  ExternalLink,
  Keyboard,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Tv,
  UserRound,
} from "lucide-react";
import { GhostButton, PrimaryButton } from "../components/Bits";
import { useApp } from "../lib/store";
import { cx, fmtDate, initials } from "../lib/format";
import type { Profile, UpdateInfo } from "../lib/types";
import { api, errText } from "../lib/api";
import { isAndroidDevice } from "../lib/tv";

function safeHost(url?: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return "link non valido";
  }
}

function sourceLabel(p: Profile): string {
  if (p.kind === "xtream") {
    const scheme = p.https ? "https" : "http";
    return `${scheme}://${p.host ?? ""}${p.port ? `:${p.port}` : ""} · utente ${p.username ?? ""}`;
  }
  return `Playlist M3U da ${safeHost(p.m3uUrl)}`;
}

export function SettingsView() {
  const profiles = useApp((s) => s.profiles);
  const activeId = useApp((s) => s.activeProfileId);
  const playlist = useApp((s) => s.playlist);
  const syncing = useApp((s) => s.syncing);
  const setModal = useApp((s) => s.setModal);
  const activate = useApp((s) => s.activate);
  const syncProfile = useApp((s) => s.syncProfile);
  const deleteProfile = useApp((s) => s.deleteProfile);
  const toast = useApp((s) => s.toast);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const isAndroid = isAndroidDevice();
  const isMac = /Macintosh|Mac OS X/i.test(navigator.userAgent) && !isAndroid;
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);

  const active = useMemo(() => profiles.find((p) => p.id === activeId) ?? null, [profiles, activeId]);

  const doActivate = async (id: string) => {
    if (id === activeId || busyId) return;
    setBusyId(id);
    try {
      await activate(id);
    } finally {
      setBusyId(null);
    }
  };

  const doDelete = async (id: string) => {
    setConfirmId(null);
    await deleteProfile(id);
  };

  const checkUpdates = async () => {
    if (checkingUpdate || downloadingUpdate) return;
    setCheckingUpdate(true);
    setUpdateError(null);
    setDownloadedPath(null);
    try {
      setUpdateInfo(await api.checkUpdate());
    } catch (e) {
      setUpdateInfo(null);
      setUpdateError(errText(e));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const downloadUpdate = async () => {
    if (!updateInfo?.hasUpdate || downloadingUpdate) return;
    setDownloadingUpdate(true);
    setUpdateError(null);
    try {
      const path = await api.downloadUpdate();
      setDownloadedPath(path);
      toast("success", "Nuova versione scaricata nella cartella Download.");
    } catch (e) {
      setUpdateError(errText(e));
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const installUpdate = async () => {
    if (!updateInfo?.hasUpdate || downloadingUpdate) return;
    setDownloadingUpdate(true);
    setUpdateError(null);
    try {
      await api.installUpdate();
    } catch (e) {
      setUpdateError(errText(e));
      setDownloadingUpdate(false);
    }
  };

  const openRelease = async () => {
    if (!updateInfo) return;
    try {
      await api.openRelease(updateInfo.htmlUrl);
    } catch (e) {
      toast("error", errText(e));
    }
  };

  return (
    <div className="no-scrollbar h-full overflow-y-auto">
      <div className="mx-auto max-w-[960px] px-7 pb-14 pt-6">
        {/* Intestazione */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-gold/80">Configurazione</div>
            <h2 className="mt-1 text-[24px] font-bold tracking-tight text-white">Profili e sorgenti</h2>
            <p className="mt-1 max-w-[560px] text-[13px] leading-relaxed text-mute">
              Ogni profilo raccoglie una playlist M3U oppure un accesso Xtream Codes, con il proprio URL EPG opzionale.
              Le password sono custodite nel portachiavi di sistema e non compaiono in chiaro.
            </p>
          </div>
          <PrimaryButton onClick={() => setModal("add")} className="inline-flex items-center gap-2">
            <Plus className="h-4 w-4" /> Aggiungi profilo
          </PrimaryButton>
        </div>

        {/* Profilo attivo */}
        {active && (
          <section className="glass mt-6 rounded-3xl p-5">
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-gold/30 to-violet/30 text-[16px] font-bold text-white">
                {initials(active.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[16px] font-semibold tracking-tight text-white">{active.name}</span>
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    In uso
                  </span>
                  <KindBadge kind={active.kind} />
                </div>
                <div className="mt-1 truncate text-[12px] text-mute">{sourceLabel(active)}</div>
                <div className="mt-0.5 text-[11.5px] text-mute/65">
                  {playlist
                    ? `${playlist.live.length.toLocaleString("it-IT")} canali · ${playlist.movies.length} film · ${playlist.series.length} serie · aggiornato il ${fmtDate(playlist.updatedAt)}`
                    : active.lastSync
                      ? `Ultima sincronizzazione: ${fmtDate(active.lastSync)}`
                      : "Non ancora sincronizzato"}
                  {active.epgUrl ? ` · EPG ${safeHost(active.epgUrl)}` : ""}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <GhostButton
                  onClick={() => void syncProfile(active.id)}
                  disabled={syncing}
                  className="!inline-flex !items-center !gap-2"
                >
                  <RefreshCw className={cx("h-3.5 w-3.5", syncing && "animate-spin")} />
                  {syncing ? "Sincronizzo…" : "Sincronizza"}
                </GhostButton>
                <GhostButton onClick={() => setModal("edit")} className="!inline-flex !items-center !gap-2">
                  <Pencil className="h-3.5 w-3.5" /> Modifica
                </GhostButton>
              </div>
            </div>

            {confirmId === active.id ? (
              <ConfirmDelete name={active.name} onCancel={() => setConfirmId(null)} onConfirm={() => void doDelete(active.id)} />
            ) : (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setConfirmId(active.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium text-mute/70 transition hover:bg-red-400/10 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Elimina profilo attivo
                </button>
              </div>
            )}
          </section>
        )}

        {/* Tutti i profili */}
        <section className="mt-8">
          <h3 className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.18em] text-mute/70">
            <UserRound className="h-3.5 w-3.5 text-gold/80" /> Tutti i profili
            <span className="rounded-md bg-white/[.06] px-1.5 py-0.5 text-[10.5px] tabular-nums text-mute">{profiles.length}</span>
          </h3>

          {profiles.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-white/10 bg-white/[.02] px-5 py-8 text-center">
              <Tv className="mx-auto h-6 w-6 text-gold/70" />
              <div className="mt-2 text-[13.5px] font-semibold text-white">Nessun profilo configurato</div>
              <p className="mx-auto mt-1 max-w-[420px] text-[12.5px] leading-relaxed text-mute">
                Aggiungi la tua playlist M3U o il tuo accesso Xtream Codes per iniziare a guardare canali, film e serie.
              </p>
              <div className="mt-4">
                <PrimaryButton onClick={() => setModal("add")} className="inline-flex items-center gap-2">
                  <Plus className="h-4 w-4" /> Aggiungi il primo profilo
                </PrimaryButton>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {profiles.map((p) => {
                const isActive = p.id === activeId;
                const isBusy = busyId === p.id;
                return (
                  <div
                    key={p.id}
                    className={cx(
                      "rounded-2xl border px-4 py-3.5 transition-colors",
                      isActive ? "border-gold/25 bg-gold/[.05]" : "border-white/[.06] bg-panel/50 hover:border-white/[.12]",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[.07] bg-gradient-to-br from-white/[.08] to-transparent text-[12.5px] font-bold text-white/90">
                        {isBusy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/15 border-t-gold" /> : initials(p.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-white">{p.name}</span>
                          <KindBadge kind={p.kind} />
                          {isActive && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300">
                              <Check className="h-3 w-3" /> attivo
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] text-mute">{sourceLabel(p)}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => void doActivate(p.id)}
                            disabled={Boolean(busyId)}
                            className="rounded-xl border border-white/[.09] bg-white/[.04] px-3 py-1.5 text-[12px] font-semibold text-white/90 transition hover:border-gold/35 hover:text-gold2 disabled:opacity-50"
                          >
                            Usa
                          </button>
                        )}
                        {isActive && (
                          <IconBtn title="Modifica profilo" onClick={() => setModal("edit")}>
                            <Pencil className="h-3.5 w-3.5" />
                          </IconBtn>
                        )}
                      </div>
                    </div>
                    {confirmId === p.id ? (
                      <ConfirmDelete name={p.name} onCancel={() => setConfirmId(null)} onConfirm={() => void doDelete(p.id)} />
                    ) : null}
                    {!isActive && confirmId !== p.id && (
                      <div className="mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setConfirmId(p.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-[11px] font-medium text-mute/55 transition hover:bg-red-400/10 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" /> Elimina
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Aggiornamenti */}
        <section className="mt-4 rounded-2xl border border-white/[.06] bg-panel/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
                <Download className="h-4 w-4 text-gold" /> Aggiornamenti
                {updateInfo && (
                  <span className="rounded-full border border-white/10 bg-white/[.05] px-2 py-0.5 text-[10px] font-medium tabular-nums text-mute">
                    v{updateInfo.currentVersion}
                  </span>
                )}
              </div>
              <p className="mt-1.5 max-w-[520px] text-[12px] leading-relaxed text-mute">
                {isAndroid
                  ? "Controlla su GitHub se è disponibile una nuova release; su Android TV scarichi e installi l'APK dalla pagina release."
                  : "Controlla su GitHub se è disponibile una nuova release e scarica il pacchetto per questo sistema."}
              </p>
            </div>
            <GhostButton
              onClick={() => void checkUpdates()}
              disabled={checkingUpdate || downloadingUpdate}
              className="!inline-flex !items-center !gap-2 !shrink-0"
            >
              <RefreshCw className={cx("h-3.5 w-3.5", checkingUpdate && "animate-spin")} />
              {checkingUpdate ? "Controllo…" : "Controlla aggiornamenti"}
            </GhostButton>
          </div>

          {updateError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-400/20 bg-red-400/[.07] px-3.5 py-3 text-[12px] leading-relaxed text-red-100/90">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span className="break-words">{updateError}</span>
            </div>
          )}

          {updateInfo && !updateInfo.hasUpdate && (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-400/[.07] px-3.5 py-3 text-[12px] text-emerald-100/90">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>
                Hai già la versione più recente, <span className="font-semibold text-white">v{updateInfo.currentVersion}</span>.
              </span>
            </div>
          )}

          {updateInfo?.hasUpdate && (
            <div className="mt-4 rounded-xl border border-gold/25 bg-gold/[.06] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-white">
                      Nuova versione v{updateInfo.latestVersion} disponibile
                    </span>
                    <span className="rounded-full border border-gold/30 bg-gold/15 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-gold2">
                      Aggiornamento
                    </span>
                  </div>
                  <div className="mt-1 text-[11.5px] text-mute">
                    {updateInfo.releaseName}
                    {updateInfo.publishedAt
                      ? ` · pubblicata il ${new Date(updateInfo.publishedAt).toLocaleDateString("it-IT", { day: "2-digit", month: "long", year: "numeric" })}`
                      : ""}
                    {updateInfo.assetName
                      ? ` · ${updateInfo.assetName}${updateInfo.assetSize ? ` (${(updateInfo.assetSize / 1024 / 1024).toFixed(1)} MB)` : ""}`
                      : " · nessun pacchetto per questo sistema"}
                  </div>
                  {updateInfo.notes && (
                    <p className="mt-2 line-clamp-3 whitespace-pre-line break-words text-[11.5px] leading-relaxed text-white/65">
                      {updateInfo.notes}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                {updateInfo.assetName && !isAndroid && (
                  <button
                    type="button"
                    onClick={() => void (isMac ? installUpdate() : downloadUpdate())}
                    disabled={downloadingUpdate}
                    className="btn-gold inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {downloadingUpdate ? (
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/25 border-t-ink" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {downloadingUpdate
                      ? isMac ? "Installo e riavvio…" : "Scarico…"
                      : isMac ? `Aggiorna a v${updateInfo.latestVersion}` : `Scarica v${updateInfo.latestVersion}`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void openRelease()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.05] px-3.5 py-2 text-[12px] font-medium text-white/85 transition hover:bg-white/[.1] hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Apri release su GitHub
                </button>
                {isAndroid && (
                  <span className="self-center text-[11px] text-mute">
                    Scarica l'APK universale e installalo su Fire TV.
                  </span>
                )}
              </div>
              {downloadedPath && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[.07] px-3 py-2.5 text-[11.5px] leading-relaxed text-emerald-100/90">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                  <span className="min-w-0 break-words">
                    File salvato in <span className="font-medium text-white">{downloadedPath}</span>
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Info & scorciatoie */}
        <section className="mt-9 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-white/[.06] bg-panel/40 p-5">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-gold" /> Privacy e credenziali
            </div>
            <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-mute">
              <li>• Le password Xtream sono salvate nel portachiavi di sistema, mai in file di log o nel browser.</li>
              <li>• I link con token restano lato applicazione e non vengono mostrati per intero.</li>
              <li>• Preferiti e cronologia recenti sono separati per ogni profilo.</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-white/[.06] bg-panel/40 p-5">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
              <Keyboard className="h-4 w-4 text-gold" /> Scorciatoie comode
            </div>
            <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-mute">
              <li className="flex items-center gap-2">
                <Kbd>Ctrl</Kbd> <Kbd>K</Kbd> apri la tavolozza dei comandi: vai a una sezione o cambia profilo senza usare il mouse.
              </li>
              <li className="flex items-center gap-2">
                <Kbd>Ctrl</Kbd> <Kbd>F</Kbd> porta il cursore nella ricerca della sezione attuale.
              </li>
              <li className="flex items-center gap-2">
                <Kbd>Esc</Kbd> chiude player, guida EPG o finestra di modifica.
              </li>
              <li className="flex items-center gap-2">
                <Kbd>Spazio</Kbd> mette in pausa o riprende il canale nel player (quando il focus non è in un campo di testo).
              </li>
              <li className="flex items-center gap-2">
                <Kbd>←</Kbd> <Kbd>→</Kbd> spostano indietro o avanti di 15 secondi i contenuti on demand.
              </li>
            </ul>
          </div>
        </section>

        {/* Guida EPG */}
        <section className="mt-4 rounded-2xl border border-white/[.06] bg-panel/40 p-5">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
            <Command className="h-4 w-4 text-gold" /> Come funziona la guida EPG
          </div>
          <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-mute">
            <li>• <span className="text-white/80 font-medium">Xtream Codes</span>: il palinsesto arriva dal portale (oggi e in onda) per ogni canale con ID stream.</li>
            <li>• <span className="text-white/80 font-medium">Playlist M3U</span>: aggiungi il link XMLTV del tuo provider nel campo EPG del profilo; i canali vengono abbinati tramite <code className="rounded bg-white/[.06] px-1">tvg-id</code>.</li>
            <li>• La guida viene scaricata una volta e riutilizzata per dodici ore; il pulsante <span className="text-white/80">Riprova</span> nel pannello del canale forza un nuovo tentativo.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}

function KindBadge({ kind }: { kind: "xtream" | "m3u" }) {
  return (
    <span
      className={cx(
        "rounded-full border px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider",
        kind === "xtream"
          ? "border-violet-400/25 bg-violet-400/10 text-violet-300"
          : "border-sky-400/25 bg-sky-400/10 text-sky-300",
      )}
    >
      {kind === "xtream" ? "Xtream Codes" : "Playlist M3U"}
    </span>
  );
}

function IconBtn({
  children,
  title,
  onClick,
  disabled,
}: {
  children: ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className="grid h-8 w-8 place-items-center rounded-xl border border-white/[.08] bg-white/[.04] text-white/80 transition hover:border-gold/30 hover:text-gold disabled:cursor-not-allowed disabled:opacity-35"
    >
      {children}
    </button>
  );
}

function ConfirmDelete({ name, onCancel, onConfirm }: { name: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-red-400/20 bg-red-400/[.07] px-3.5 py-2.5">
      <AlertTriangle className="h-4 w-4 shrink-0 text-red-300" />
      <span className="min-w-0 flex-1 text-[12px] leading-snug text-red-100/90">
        Eliminare «{name}»? Preferiti, playlist in cache e password verranno rimossi.
      </span>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-white/10 bg-white/[.05] px-3 py-1.5 text-[11.5px] font-medium text-white/85 hover:bg-white/[.1]"
        >
          Annulla
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="rounded-lg bg-red-500/85 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-red-500"
        >
          Elimina
        </button>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex shrink-0 items-center rounded-md border border-white/15 bg-white/[.07] px-1.5 py-0.5 font-sans text-[10.5px] font-semibold text-white/85 shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)]">
      {children}
    </kbd>
  );
}
