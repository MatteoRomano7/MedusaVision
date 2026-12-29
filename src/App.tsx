import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { Toasts } from "./components/Toasts";
import { ProfileModal } from "./components/ProfileModal";
import { CommandPalette } from "./components/CommandPalette";
import { GuideDrawer } from "./components/GuideDrawer";
import { PlayerView } from "./components/PlayerView";
import { Logo } from "./components/Logo";
import { HomeView } from "./views/HomeView";
import { LiveView } from "./views/LiveView";
import { MoviesView } from "./views/MoviesView";
import { SeriesView } from "./views/SeriesView";
import { FavoritesView } from "./views/FavoritesView";
import { GuideView } from "./views/GuideView";
import { MultiView } from "./views/MultiView";
import { DownloadsView } from "./views/DownloadsView";
import { HiddenView } from "./views/HiddenView";
import { RecentView } from "./views/RecentView";
import { SettingsView } from "./views/SettingsView";
import { MEDUSA } from "./lib/medusa";
import { useApp } from "./lib/store";
import { isMacDevice } from "./lib/tv";
import { useTvNavigation } from "./lib/tvnav";

function CurrentView() {
  const view = useApp((s) => s.view);
  switch (view) {
    case "live":
      return <LiveView />;
    case "movies":
      return <MoviesView />;
    case "series":
      return <SeriesView />;
    case "guide":
      return <GuideView />;
    case "multistream":
      return <MultiView />;
    case "favorites":
      return <FavoritesView />;
    case "downloads":
      return <DownloadsView />;
    case "recent":
      return <RecentView />;
    case "hidden":
      return <HiddenView />;
    case "settings":
      return <SettingsView />;
    case "home":
    default:
      return <HomeView />;
  }
}

function Splash() {
  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-black">
      <div className="pointer-events-none absolute -left-24 top-1/4 h-96 w-96 rounded-full bg-violet/20 blur-[120px]" />
      <div className="pointer-events-none absolute -right-16 bottom-1/4 h-96 w-96 rounded-full bg-gold/10 blur-[120px]" />
      <div className="relative flex flex-col items-center gap-5">
        <Logo size={52} />
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/10 border-t-gold" />
        <span className="text-[12.5px] text-mute">Preparo la tua TV…</span>
      </div>
    </div>
  );
}

export default function App() {
  useTvNavigation();
  const ready = useApp((s) => s.ready);
  const bootError = useApp((s) => s.bootError);
  const profileCount = useApp((s) => s.profiles.length);

  useEffect(() => {
    void useApp.getState().boot();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const st = useApp.getState();
      // Palette: ⌘K su Mac, Ctrl+K su Windows e Linux (su TV porta alla ricerca).
      const paletteKey = isMacDevice() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (paletteKey && e.key.toLowerCase() === "k") {
        if (st.modal) return;
        e.preventDefault();
        st.setPalette(!st.paletteOpen);
        return;
      }
      if (mod && e.key.toLowerCase() === "f") {
        if (st.modal || st.player || st.paletteOpen) return;
        e.preventDefault();
        const el = document.getElementById("rommat-search") as HTMLInputElement | null;
        if (el) {
          el.focus();
          el.select();
        }
        return;
      }
      if (e.key === "Escape") {
        if (st.player) return; // gestito dal player
        if (st.paletteOpen) {
          st.setPalette(false);
          return;
        }
        if (st.modal) {
          st.setModal(null);
          return;
        }
        if (st.guideChannel) {
          st.closeGuide();
          return;
        }
        if (st.seriesDetail) {
          st.closeSeries();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!ready) return <Splash />;

  if (bootError && profileCount === 0) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#07070c] px-6">
        <div className="w-full max-w-[460px] rounded-3xl border border-red-400/20 bg-[#110c10]/95 p-7 text-center shadow-2xl">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-red-400/25 bg-red-400/10 text-red-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-[17px] font-bold tracking-tight text-white">MedusaVision non è riuscita ad avviarsi</h1>
          <p className="mt-2 break-words text-[13px] leading-relaxed text-mute">{bootError}</p>
          <button
            type="button"
            onClick={() => void useApp.getState().boot()}
            className="btn-gold mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
          >
            <RotateCcw className="h-4 w-4" /> Riprova
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-dpad-scope="app" className="flex h-screen w-screen overflow-hidden bg-[#07070c] text-white">
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main data-dpad-scope="main" className="relative min-h-0 flex-1 overflow-hidden">
          <pre aria-hidden className="medusa-bg">{MEDUSA}</pre>
          <div className="relative z-10 h-full w-full">
            <CurrentView />
          </div>
        </main>
      </div>

      <GuideDrawer />
      <PlayerView />
      <ProfileModal />
      <CommandPalette />
      <Toasts />
    </div>
  );
}
