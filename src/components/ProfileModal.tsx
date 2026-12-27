import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff, Link2, Lock, Server, ShieldCheck, UserRound, X } from "lucide-react";
import { useApp } from "../lib/store";
import { errText } from "../lib/api";
import { cx } from "../lib/format";
import type { ProfileInput } from "../lib/types";

const inputCls =
  "w-full rounded-xl border border-white/[.08] bg-black/30 px-3.5 py-2.5 text-[13px] text-white placeholder:text-mute/45 outline-none transition focus:border-gold/45 focus:bg-black/45 focus:shadow-[0_0_0_3px_rgba(246,193,119,0.08)]";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-mute/75">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-snug text-mute/60">{hint}</span>}
    </label>
  );
}

export function ProfileModal() {
  const modal = useApp((s) => s.modal);
  const setModal = useApp((s) => s.setModal);
  const saveProfile = useApp((s) => s.saveProfile);
  const syncProfile = useApp((s) => s.syncProfile);
  const activeProfile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? null);

  const editing = modal === "edit" ? activeProfile : null;

  const [name, setName] = useState("");
  const [kind, setKind] = useState<"xtream" | "m3u">("xtream");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [https, setHttps] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [m3uUrl, setM3uUrl] = useState("");
  const [epgUrl, setEpgUrl] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!modal) return;
    setError(null);
    setSaving(false);
    setShow(false);
    setPassword("");
    setModalSeed();
    const t = window.setTimeout(() => nameRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal]);

  function setModalSeed() {
    if (editing) {
      setName(editing.name);
      setKind(editing.kind);
      setHost(editing.host ?? "");
      setPort(editing.port ?? "");
      setHttps(Boolean(editing.https));
      setUsername(editing.username ?? "");
      setM3uUrl(editing.m3uUrl ?? "");
      setEpgUrl(editing.epgUrl ?? "");
    } else {
      setName("");
      setKind("xtream");
      setHost("");
      setPort("");
      setHttps(false);
      setUsername("");
      setM3uUrl("");
      setEpgUrl("");
    }
  }

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) setModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal, saving, setModal]);

  if (!modal) return null;

  const close = () => {
    if (!saving) setModal(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    const input: ProfileInput = {
      id: editing?.id,
      name: name.trim(),
      kind,
      epgUrl: epgUrl.trim(),
      ...(kind === "xtream"
        ? {
            host: host.trim(),
            port: port.trim(),
            https,
            username: username.trim(),
            password,
          }
        : { m3uUrl: m3uUrl.trim() }),
    };
    try {
      const saved = await saveProfile(input);
      if (!mounted.current) return;
      if (editing) {
        setModal(null);
        void syncProfile(saved.id);
      } else {
        setModal(null);
      }
    } catch (err) {
      if (!mounted.current) return;
      setError(errText(err));
      setSaving(false);
    }
  };

  const inputHttps = https;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="anim-fade absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={close} />
      <div
        role="dialog"
        aria-modal="true"
        data-dpad-scope="profile-modal"
        aria-label={editing ? "Modifica profilo" : "Nuovo profilo"}
        className="anim-pop relative flex max-h-[92vh] w-full max-w-[560px] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#10101a] shadow-[0_40px_120px_-20px_rgba(0,0,0,0.95)]"
      >
        <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-gold/[.08] blur-3xl" />
        <div className="relative flex items-center gap-3 border-b border-white/[.06] px-6 py-4">
          <div className="grid h-10 w-10 place-items-center rounded-xl border border-gold/25 bg-gold/[.1] text-gold">
            {editing ? <Server className="h-[18px] w-[18px]" /> : <Link2 className="h-[18px] w-[18px]" />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-bold tracking-tight text-white">{editing ? "Modifica profilo" : "Nuovo profilo"}</h2>
            <p className="text-[11.5px] text-mute">
              {editing ? "Aggiorna i dati della sorgente. La password resta quella salvata se lasci il campo vuoto." : "Collega una playlist M3U o un accesso Xtream Codes."}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Chiudi"
            disabled={saving}
            className="grid h-9 w-9 place-items-center rounded-xl border border-white/[.08] bg-white/[.04] text-white/80 transition hover:bg-white/[.09] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void submit(e)} className="no-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
          <div className="space-y-4">
            <Field label="Nome del profilo">
              <input
                ref={nameRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Es. Casa, Famiglia, Backup"
                autoComplete="off"
                className={inputCls}
              />
            </Field>

            <div>
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-mute/75">Tipo di sorgente</span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { k: "xtream" as const, title: "Xtream Codes", sub: "Host, utente e password" },
                    { k: "m3u" as const, title: "Playlist M3U", sub: "Link diretto alla lista" },
                  ] as const
                ).map((opt) => {
                  const active = kind === opt.k;
                  return (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => setKind(opt.k)}
                      className={cx(
                        "rounded-xl border px-3.5 py-2.5 text-left transition",
                        active
                          ? "border-gold/45 bg-gold/[.12] shadow-[0_0_0_3px_rgba(246,193,119,0.06)]"
                          : "border-white/[.08] bg-white/[.03] hover:border-white/15 hover:bg-white/[.05]",
                      )}
                    >
                      <div className={cx("text-[13px] font-semibold", active ? "text-gold2" : "text-white/90")}>{opt.title}</div>
                      <div className="mt-0.5 text-[10.5px] text-mute/70">{opt.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {kind === "xtream" ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_130px]">
                  <Field label="Host del portale">
                    <input
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder="es. tv.mioprovider.com"
                      autoComplete="off"
                      spellCheck={false}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Porta">
                    <input
                      value={port}
                      onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, "").slice(0, 5))}
                      placeholder="8080"
                      inputMode="numeric"
                      className={inputCls}
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span className="mr-1 self-center text-[10.5px] uppercase tracking-wider text-mute/55">Porte comuni:</span>
                  {["80", "8080", "8000", "8888", "8899", "25461"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPort(p)}
                      className={cx(
                        "rounded-lg border px-2 py-0.5 text-[11px] tabular-nums transition",
                        port === p ? "border-gold/40 bg-gold/[.12] text-gold2" : "border-white/[.07] bg-white/[.03] text-mute hover:text-white",
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-[12.5px] text-white/85">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={inputHttps}
                    onClick={() => setHttps((v) => !v)}
                    className={cx(
                      "relative h-6 w-11 rounded-full border transition",
                      inputHttps ? "border-gold/50 bg-gold/70" : "border-white/12 bg-white/[.07]",
                    )}
                  >
                    <span
                      className={cx(
                        "absolute top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-all",
                        inputHttps ? "left-[22px]" : "left-0.5",
                      )}
                    />
                  </button>
                  Usa HTTPS (porta sicura)
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Username">
                    <div className="relative">
                      <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute/45" />
                      <input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="il tuo username"
                        autoComplete="off"
                        spellCheck={false}
                        className={cx(inputCls, "pl-9")}
                      />
                    </div>
                  </Field>
                  <Field label="Password" hint={editing ? "Vuoto = mantieni la password attuale." : undefined}>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute/45" />
                      <input
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        type={show ? "text" : "password"}
                        placeholder={editing ? "••••••••" : "la tua password"}
                        autoComplete="new-password"
                        spellCheck={false}
                        className={cx(inputCls, "pl-9 pr-10")}
                      />
                      <button
                        type="button"
                        onClick={() => setShow((v) => !v)}
                        aria-label={show ? "Nascondi password" : "Mostra password"}
                        className="absolute right-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-mute/60 transition hover:bg-white/[.07] hover:text-white"
                      >
                        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </Field>
                </div>
              </>
            ) : (
              <Field label="Link playlist M3U" hint="Incolla l'indirizzo completo fornito dal tuo provider (get.php?...&type=m3u_plus oppure un link .m3u).">
                <div className="relative">
                  <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mute/45" />
                  <input
                    value={m3uUrl}
                    onChange={(e) => setM3uUrl(e.target.value)}
                    type={show ? "text" : "password"}
                    placeholder="https://provider.example/get.php?username=…&password=…&type=m3u_plus"
                    autoComplete="off"
                    spellCheck={false}
                    className={cx(inputCls, "pl-9 pr-10 text-[12px]")}
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? "Nascondi link" : "Mostra link"}
                    className="absolute right-2.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-mute/60 transition hover:bg-white/[.07] hover:text-white"
                  >
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
            )}

            <Field
              label="Guida EPG (opzionale)"
              hint={
                kind === "m3u"
                  ? "Link XMLTV (.xml o .xml.gz) per il palinsesto. Senza guida i canali funzionano ma non mostrano i programmi."
                  : "Alcuni portali espongono la guida via XMLTV invece che via API: inserisci qui il link se il tuo provider lo richiede."
              }
            >
              <input
                value={epgUrl}
                onChange={(e) => setEpgUrl(e.target.value)}
                placeholder="https://provider.example/xmltv.php?username=…&password=…"
                autoComplete="off"
                spellCheck={false}
                className={cx(inputCls, "text-[12px]")}
              />
            </Field>

            <div className="flex items-start gap-2.5 rounded-xl border border-white/[.07] bg-white/[.025] px-3.5 py-3 text-[11.5px] leading-relaxed text-mute">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300/90" />
              <span>
                Le credenziali restano su questo computer: password e link con token vengono gestiti dal backend sicuro e non
                finiscono nei log. Usa solo abbonamenti di cui sei titolare.
              </span>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-400/25 bg-red-400/[.08] px-3.5 py-3 text-[12.5px] leading-relaxed text-red-200">
                {error}
              </div>
            )}
          </div>

          <div className="mt-5 flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-white/[.06] pt-4">
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-2.5 text-[12.5px] font-medium text-white/85 transition hover:bg-white/[.08] disabled:opacity-50"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-gold inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/25 border-t-ink" />}
              {saving ? (editing ? "Salvo…" : "Salvo e sincronizzo…") : editing ? "Salva modifiche" : "Aggiungi e sincronizza"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
