# MedusaVision

Player IPTV per **Linux**, **macOS** e **Fire TV / Android TV** con interfaccia scura e dettagli oro: playlist **M3U**, portali **Xtream Codes**, guida **EPG** (XMLTV e Xtream), **preferiti**, cronologia, **ripresa della visione** e player video **integrato nella stessa finestra**, con **mini player PiP** sempre in primo piano sul desktop, **multistream fino a 4 canali** affiancati e controllo aggiornamenti dalle release GitHub.

> Usa MedusaVision solo con abbonamenti e sorgenti che hai il diritto di riprodurre.

## Avvio

Dalla cartella del progetto:

```bash
npm install          # solo la prima volta
npm run tauri dev    # sviluppo, con ricarica automatica
```

Per il binario ottimizzato (senza bundle):

```bash
npx tauri build --no-bundle
./src-tauri/target/release/MedusaVision
```

Se la build release non è ancora presente, `./avvia.sh` avvia automaticamente la modalità sviluppo.

### Windows

Requisiti: Node 20+, toolchain Rust MSVC e GStreamer MSVC x86_64 (installer ufficiale 1.28.x, tipo `devel`, che include runtime e file di sviluppo). Il player video su Windows usa il backend GStreamer del plugin Tauri; `scripts/prepare-gstreamer.ps1` copia DLL e plugin in `src-tauri/gstreamer/`, che l'installer NSIS include accanto a `MedusaVision.exe` (l'app quindi non richiede GStreamer installato sul PC di destinazione).

```powershell
# dopo aver installato GStreamer con tipo "devel" in C:\gstreamer\1.0\msvc_x86_64
./scripts/prepare-gstreamer.ps1
npm install
npx tauri build --bundles nsis
```

### macOS

Requisiti: Node 20+, toolchain Rust, Xcode Command Line Tools e `mpv` da Homebrew (`brew install mpv pkg-config`). La build usa libmpv tramite il rendering software del plugin video, quindi non servono OpenGL né permessi di registrazione schermo.

```bash
npm install
npx tauri build --bundles app
open "src-tauri/target/release/bundle/macos/MedusaVision.app"
```

L'app pronta si copia in `/Applications` (oppure `~/Applications` se l'utente non è amministratore). Su macOS i dati si trovano in `~/Library/Application Support/com.rommat.tv/` e le password Xtream nel portachiavi di sistema (`MedusaVision`).

## Primo avvio

1. Apri **Impostazioni** dalla barra laterale (o `Ctrl+K` → “Apri impostazioni”).
2. Premi **Aggiungi profilo** e scegli il tipo di sorgente:
   - **Xtream Codes**: host, porta, evento HTTPS, nome utente e password.
   - **Playlist M3U**: link diretto alla playlist e, se disponibile, link XMLTV per la guida EPG.
3. Salva: MedusaVision sincronizza subito canali live, film e serie.
4. I dati compaiono in **Home**, **Canali live**, **Film** e **Serie TV**. La guida EPG è nelle viste **Guida** e nel pannello laterale del player; la stella aggiunge elementi a **Preferiti**.

## Fire TV / Android TV

Su Fire TV e dispositivi Android TV (Android 7 o successivo, API 24+) MedusaVision usa il player **Media3/MediaCodec** nativo e la navigazione con il **telecomando**:

- **Frecce**: spostano il fuoco evidenziato tra voci, card e controlli.
- **OK / Seleziona**: apre la voce o il canale; nel player con i controlli nascosti fa comparire i comandi, con i controlli visibili attiva il controllo selezionato.
- **Play/Pausa** e **Riavvolgi / Avanti**: pausa e salti di 15 secondi.
- **Indietro**: chiude, nell'ordine, pannelli e modali, il player, la vista corrente; dalla schermata iniziale chiude l'app.

L'APK è **universale** (`arm64-v8a` + `armeabi-v7a`) e si installa anche sul Fire TV Stick. Dalla schermata **Impostazioni → Aggiornamenti** su Android TV viene indicato l'APK della release più recente e il pulsante apre la pagina GitHub nel browser di sistema per scaricarlo e installarlo.

Per installare da computer con ADB:

```bash
adb install -r MedusaVision-v0.6.0-android-universal.apk
```

### Build Android

Servono JDK 17, Android SDK (piattaforma 36, build-tools 36), NDK 27 e i target Rust `armv7-linux-androideabi` e `aarch64-linux-android`. Il progetto Android generato è in `src-tauri/gen/android/`; la firma release legge `src-tauri/gen/android/keystore.properties` (ignorato da Git, insieme al keystore, che va conservato fuori dal repository).

```bash
npx tauri android build --apk --ci --target armv7 aarch64
```

L'APK firmato viene creato in `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.

## Scorciatoie

| Tasto | Azione |
| --- | --- |
| `Ctrl+K` | Tavolozza comandi: cambia sezione, profilo, azioni del player, senza usare le frecce |
| `Ctrl+F` | Porta il cursore nella ricerca della sezione attiva |
| `Esc` | Chiude player, guida, finestra di modifica o tavolozza |
| `Spazio` | Pausa / riprendi il player (fuori dai campi di testo) |
| `M` | Muto |
| `F` | Schermo intero del player |
| `P` | Mini player PiP / torna al player |
| `←` / `→` | Indietro / avanti di 15 secondi (contenuti on demand e con durata) |

Nel player sono disponibili anche velocità di riproduzione, tracce audio e sottotitoli, adatta/riempi/estendi, barra di avanzamento VOD, salti di 15 secondi (anche con i tasti freccia sinistra/destra), mini player PiP ridimensionabile e trascinabile (anche dagli angoli) e chiusura. Su Fire TV / Android TV il telecomando sostituisce mouse e scorciatoie da tastiera; il PiP e il pannello informazioni non sono mostrati.

## Cosa include

- **Profili multipli**: ogni profilo ha playlist, preferiti, cronologia e cache EPG separati; il profilo attivo viene ricordato.
- **Sicurezza**: le password Xtream sono salvate solo nel portachiavi di sistema; URL con credenziali restano nel backend Rust e non vengono scritti nei log o nel `localStorage`.
- **Sincronizzazione**: M3U con estensione del flusso, Xtream con categorie live/VOD/serie e dettagli episodi (`get_series_info`).
- **EPG**: Xtream `get_short_epg` (in onda) e `get_simple_data_table` (giorno); M3U da XMLTV scaricato e messo in cache 12 ore (max 120 MB). Programma in onda, prossimo e barra di avanzamento.
- **Preferiti**: stella su canali, film e serie, con viste dedicate e filtro di ricerca.
- **Continua a guardare**: film ed episodi ripartono da dove erano rimasti; la riga in Home mostra la barra di avanzamento e sparisce a fine visione.
- **Tasto Cerca in barra laterale**: apre la tavolozza comandi anche dal telecomando, riportando il fuoco sulla voce a chiusura.
- **Download offline**: film ed episodi si salvano sul dispositivo con il pulsante di download (sulle card dei film e accanto agli episodi), con avanzamento, annullamento, retry e riproduzione anche senza connessione.
- **Visualizzati di recente**: una vista dedicata a film, episodi e canali live aperti, con ripresa dal punto lasciato o rimozione dalla lista.
- **Rail categorie**: colonna laterale con categorie, conteggi e nota contestuale in Live, Film, Serie TV, Download e Recenti.
- **Player integrato**: stream live e VOD nella stessa finestra, con pannello laterale “In onda”, controlli in sovrimpressione e auto-hide.
- **Multistream**: fino a 4 flussi contemporanei in griglia (1, 2 o 4 riquadri), con URL diretto o risoluzione del flusso, pausa, muto e chiusura indipendenti per riquadro.
- **Aggiornamenti**: verifica della release più recente su GitHub senza autenticazione, download del pacchetto adatto a Linux x86_64 o macOS arm64 nella cartella Download (su Android TV viene indicato l'APK e si apre la pagina release nel browser) e link alla pagina della release.
- **Command palette**: navigazione completa con tastiera e mouse, ricerca a due livelli (sezioni e risultati del catalogo).
- **Stati di errore leggibili** in italiano: server non raggiungibile, playlist non valida, password mancante dal portachiavi, canale senza EPG, ecc.

## Release

Le build precompilate sono pubblicate nelle [Release GitHub](https://github.com/MatteoRomano7/MedusaVision/releases/latest) (versione corrente `v0.6.3`):

- **macOS Apple Silicon**: `MedusaVision-v0.6.0-macOS-arm64.zip` contiene `MedusaVision.app` (firmata ad hoc). Estrarre, spostare l'app in `/Applications`; se il sistema la blocca perché scaricata, usare “Apri” dal menu contestuale.
- **Windows x64**: `MedusaVision-v0.6.3-windows-x64-setup.exe` installa `MedusaVision.exe` con il runtime GStreamer incluso.
- **Linux x86_64 (CachyOS/Arch)**: `MedusaVision-v0.6.0-linux-x86_64.tar.gz` contiene il binario `rommat-tv` con il README. Richiede le librerie di sistema (WebKitGTK 4.1, GTK 3, libmpv) e un portachiavi attivo; avvio con `./MedusaVision`.
- **Fire TV / Android TV**: `MedusaVision-v0.6.0-android-universal.apk` (universale `arm64-v8a` + `armeabi-v7a`, Android 7+). Firmato con chiave release; installazione tramite Downloader, File manager o `adb install -r`.

## Struttura

```
src/                 frontend React + TypeScript + Tailwind 4 (Zustand per lo stato)
  components/        player, palette, drawer EPG, card, modale profilo
  views/             home, live, film, serie, guida, preferiti, multistream, download, recenti, impostazioni
  lib/               tipi, API Tauri, store, formattazione
src-tauri/           backend Rust (Tauri 2)
  src/lib.rs         comandi Tauri e orchestrazione
  src/store.rs       profili JSON, preferiti, cronologia, portachiavi
  src/xtream.rs      client Xtream Codes
  src/m3u.rs         parser M3U
  src/xmltv.rs       download/cache/parser XMLTV
  gen/android/       progetto Android/Fire TV (manifest, MainActivity, firma locale ignorata)
  vendor/            patch locali di tauri-runtime-wry e tauri-plugin-video (vedi sotto)
```

I dati dell'utente si trovano in `$XDG_DATA_HOME/com.rommat.tv/` su Linux (di norma `~/.local/share/com.rommat.tv/`) e in `~/Library/Application Support/com.rommat.tv/` su macOS: `profiles.json`, `favorites.json`, `playlists/`, `xmltv/`. Le password non sono in questi file. Su Android i dati stanno nella cartella privata dell'app (`files/`): profili e playlist in JSON, password in `secrets/<id>` con permessi `0600`.

## Note tecniche sulle patch

### macOS

Il backend macOS di `tauri-plugin-video` è in `src-tauri/vendor/tauri-plugin-video/src/desktop/macos.rs`: usa libmpv con l'API di rendering software (`MPV_RENDER_API_TYPE_SW`), copia i frame in un `CGImage` e li presenta in un `CALayer` della vista nativa sovrapposta alla webview. Il pacchetto npm `@get-air/video-tauri` è vendored in `vendor/get-air-video-tauri` per allineare il compositing del foro video su macOS. Le dipendenze macOS (libmpv2, objc2, ecc.) sono attive solo per quel target.

### Linux (GTK)

`src-tauri/vendor/tauri-runtime-wry` è una copia di `tauri-runtime-wry 2.11.4` con una correzione in `src/undecorated_resizing.rs`: quando la webview è racchiusa in un `GtkOverlay` (come fa il plugin video), i gestori di pressione/touch risalgono agli antenati per trovare la `GtkWindow` invece di andare in panico. La patch è agganciata con `[patch.crates-io]` in `src-tauri/Cargo.toml`. Può essere rimossa quando upstream corregge il problema.

## Diagnostica

- Log di sviluppo: `npm run tauri dev` (Rust e frontend nella stessa console).
- Verifica tipi: `npx tsc --noEmit`.
- Controllo Rust: `cd src-tauri && cargo check`.
- Build frontend: `npm run build`.

Requisiti desktop: Node 20+, Rust 1.92+, toolchain Tauri per Linux (WebKitGTK 4.1, GTK 3, libsoup 3, libmpv, librsvg) e un portachiavi attivo (Secret Service / KWallet) per le password Xtream. Per Android/Fire TV: JDK 17, Android SDK 36, NDK 27 e Gradle wrapper incluso nel progetto.
