import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/base.css";
import App from "./App.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { preloadParts } from "./preload.ts";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// After the page itself, so that they do not hold it up.
if (document.readyState === "complete") void preloadParts();
else window.addEventListener("load", () => void preloadParts(), { once: true });
