import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { errorText } from "./supabase";

// ---- Toast messages: a tiny global store.

type Toast = { id: number; kind: "ok" | "error"; text: string };
let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const toast = {
  ok: (text: string) => push("ok", text),
  error: (text: string) => push("error", text),
};

function push(kind: Toast["kind"], text: string) {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, kind, text }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, kind === "error" ? 8000 : 3500);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => toasts,
  );
  return (
    <div className="fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
      {list.map((t) => (
        <div key={t.id} className={`${t.kind === "ok" ? "alert-ok" : "alert-error"} shadow-lg`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---- Run a change: show errors, refresh all data, report success.

export function useRun() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
      setBusy(true);
      try {
        await fn();
        await qc.invalidateQueries();
        if (success) toast.ok(success);
        return true;
      } catch (e) {
        toast.error(errorText(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [qc],
  );
  return { run, busy };
}

/** Update document.title. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
