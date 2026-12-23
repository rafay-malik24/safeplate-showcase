import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { router } from "./app/router";
// T5 Open Gauge (OFL-1.1, self-hosted): Geologica with its SHRP axis (wght + SHRP build) + SUSE Mono.
import "@fontsource-variable/geologica/shrp.css";
import "@fontsource-variable/suse-mono/wght.css";
import "./styles/index.css";
import "./styles/tokens.generated.css";
import "./styles/app.css";
import "./ui/kit.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
