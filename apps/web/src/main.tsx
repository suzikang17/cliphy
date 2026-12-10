import { Review } from "./pages/Review";
import { Creators } from "./pages/Creators";
import "@fontsource-variable/dm-sans";
import "./main.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AuthProvider } from "./lib/auth-context";
import { initAnalytics } from "./lib/analytics";
import { ConsentBanner } from "./components/ConsentBanner";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { SummaryPage } from "./pages/SummaryPage";
import { Subscriptions } from "./pages/Subscriptions";
import { SavePage } from "./pages/SavePage";

initAnalytics();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/save" element={<SavePage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/review" element={<Review />} />
            <Route path="/creators" element={<Creators />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/summary/:id" element={<SummaryPage />} />
            <Route path="/subscriptions" element={<Subscriptions />} />
          </Route>
        </Routes>
        <ConsentBanner />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
