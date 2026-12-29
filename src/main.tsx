import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { isTvDevice } from "./lib/tv";

if (isTvDevice()) {
  // La TV ha densità 320 su 1080p: solo 960 px logici. Rimpiccioliamo l'interfaccia
  // con uno zoom e allarghiamo il contenitore di pari misura, così riempie lo schermo.
  const z = 0.68;
  const fit = () => {
    const el = document.getElementById("root");
    if (!el) return;
    el.style.transformOrigin = "0 0";
    el.style.transform = `scale(${z})`;
    el.style.width = `${window.innerWidth / z}px`;
    el.style.height = `${window.innerHeight / z}px`;
  };
  fit();
  window.addEventListener("resize", fit);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
