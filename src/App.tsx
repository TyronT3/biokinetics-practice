import { lazy, Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router";
import AdminLayout, { Loading } from "./components/AdminLayout";
import { supabaseConfigured } from "./lib/supabase";
import BookPage from "./pages/BookPage";
import LoginPage from "./pages/LoginPage";

// Admin pages load on demand so the public booking page stays small.
const AppointmentPage = lazy(() => import("./pages/AppointmentPage"));
const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const ClientPage = lazy(() => import("./pages/ClientPage"));
const ClientsPage = lazy(() => import("./pages/ClientsPage"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const InvoicePage = lazy(() => import("./pages/InvoicePage"));
const InvoicesPage = lazy(() => import("./pages/InvoicesPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const CodesPage = lazy(() => import("./pages/CodesPage"));

export default function App() {
  if (!supabaseConfigured) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <div className="alert-error">
          Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (see .env.example).
        </div>
      </main>
    );
  }
  return (
    <HashRouter>
      <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<BookPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="appointments/:id" element={<AppointmentPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/new" element={<ClientPage />} />
          <Route path="clients/:id" element={<ClientPage />} />
          <Route path="invoices" element={<InvoicesPage />} />
          <Route path="invoices/:id" element={<InvoicePage />} />
          <Route path="codes" element={<CodesPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </HashRouter>
  );
}
