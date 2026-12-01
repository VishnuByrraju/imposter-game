import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Reliability-first boot: remove legacy service workers/caches so gameplay
// never gets stuck on stale bundles during round transitions.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    (async () => {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      } catch {}

      try {
        if (window.caches) {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((k) => k.startsWith("imposter-"))
              .map((k) => caches.delete(k))
          );
        }
      } catch {}
    })();
  });
}
