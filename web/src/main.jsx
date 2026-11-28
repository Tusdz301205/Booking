import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import { AppErrorBoundary } from "./components/layout/AppErrorBoundary.jsx";
// Nếu project dùng Tailwind CSS, import file index.css có @tailwind directives ở đây, ví dụ:
import "./index.css";
import "./styles/theme.css";
import "./styles/mobile-booking.css";
import "./styles/mobile-public.css";
import "./styles/luxury-home.css";
import "./styles/wellness-home.css";
import "./styles/glowme-system.css";
import "./styles/site-chrome.css";
import "./styles/glowme-pages.css";
import "./styles/workspace-auth-theme.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary><App /></AppErrorBoundary>
  </React.StrictMode>
);
