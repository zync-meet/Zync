import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { watchForErrors } from "@/lib/error-reports";
import "./index.css";
import { registerSW } from "virtual:pwa-register";

watchForErrors();
registerSW({ immediate: true });

// Locates the HTML element with the ID of 'root', asserts it is non-null with the '!' operator, and renders the imported App component into this DOM node to start the application.
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary where="app" fullScreen>
    <App />
  </ErrorBoundary>
);
