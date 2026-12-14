import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { WorkspaceBrandProvider } from "./lib/branding";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WorkspaceBrandProvider><App /></WorkspaceBrandProvider>
  </StrictMode>,
);
