import { useState } from "react";
import { Navigate } from "react-router";
import { Field, formValues } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useTitle } from "@/lib/feedback";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  useTitle("Sign in");
  const { session, loading } = useAuth();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (!loading && session) return <Navigate to="/admin" replace />;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    setPending(true);
    setError("");
    const { error } = await supabase.auth.signInWithPassword({ email: v.email, password: v.password });
    setPending(false);
    if (error) setError(error.message === "Invalid login credentials" ? "Incorrect email or password." : error.message);
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-sm">
        <h1 className="mb-1 text-xl">Practice admin</h1>
        <p className="mb-5 text-sm text-slate-500">Sign in to manage bookings and invoices.</p>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required autoFocus />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          {error && <div className="alert-error">{error}</div>}
          <button className="btn btn-primary w-full" disabled={pending}>
            {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}
