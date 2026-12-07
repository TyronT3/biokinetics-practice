import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "./supabase";

type AuthState = { loading: boolean; session: Session | null; isAdmin: boolean };

const AuthContext = createContext<AuthState>({ loading: true, session: null, isAdmin: false });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ loading: true, session: null, isAdmin: false });

  useEffect(() => {
    let current = 0;
    const update = async (session: Session | null) => {
      const call = ++current;
      let isAdmin = false;
      if (session) {
        const { data } = await supabase.rpc("is_admin");
        isAdmin = data === true;
      }
      if (call === current) setState({ loading: false, session, isAdmin });
    };
    supabase.auth.getSession().then(({ data }) => update(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Token refreshes don't change who is signed in.
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        setTimeout(() => update(session), 0); // don't call Supabase inside the callback
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
