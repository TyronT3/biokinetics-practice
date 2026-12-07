import { Navigate, NavLink, Outlet } from "react-router";
import { useAuth } from "@/lib/auth";
import { useSettings } from "@/lib/queries";
import { supabase } from "@/lib/supabase";

const NAV = [
  { to: "/admin", label: "Dashboard", end: true },
  { to: "/admin/calendar", label: "Calendar" },
  { to: "/admin/clients", label: "Clients" },
  { to: "/admin/invoices", label: "Invoices" },
  { to: "/admin/codes", label: "Codes & tariffs" },
  { to: "/admin/settings", label: "Settings" },
];

export default function AdminLayout() {
  const { loading, session, isAdmin } = useAuth();
  const settings = useSettings();

  if (loading) return <Loading />;
  if (!session) return <Navigate to="/admin/login" replace />;
  if (!isAdmin) {
    return (
      <main className="mx-auto max-w-md p-8">
        <div className="card space-y-3">
          <h2>No access</h2>
          <p className="text-sm text-slate-600">
            {session.user.email} is signed in but is not set up as the practice admin.
          </p>
          <button className="btn" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="font-semibold text-slate-900">{settings.data?.practice.name ?? "Practice"}</span>
          <nav className="flex flex-wrap gap-1">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm hover:no-underline ${
                    isActive ? "bg-brand-50 font-medium text-brand-700" : "text-slate-600 hover:bg-slate-100"
                  }`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <a href="#/" target="_blank" rel="noreferrer">
              Booking page ↗
            </a>
            <button className="btn btn-sm" onClick={() => supabase.auth.signOut()}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}

export function Loading() {
  return <div className="py-16 text-center text-slate-400">Loading…</div>;
}
