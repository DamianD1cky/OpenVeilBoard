import { useEffect, useState, useRef } from "react";
import { supabase } from "../../../lib/supabase/client";
import { recordAuthTransientNetworkError } from "../../../lib/diagnosticsRegistry";
import { getAccessErrorMessage } from "../domain/account";
import type { AppSession } from "../domain/types";
import {
  classifyAuthSessionError,
  clearSupabaseAppSession,
  getSupabaseAppSession,
  prepareSupabaseSession,
} from "../data/supabaseSession";

const VISIBILITY_RECHECK_COOLDOWN_MS = 60_000;

export function useAuthSession() {
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const [state, setState] = useState<{
    session: AppSession | null;
    loading: boolean;
    error: string;
    networkDegraded: boolean;
  }>({
    session: getSupabaseAppSession(),
    loading: true,
    error: "",
    networkDegraded: false,
  });
  useEffect(() => {
    if (!supabase) {
      setState({
        session: null,
        loading: false,
        error: "",
        networkDegraded: false,
      });
      return;
    }
    const client = supabase;
    let disposed = false;
    let version = 0;
    let lastRecheckAt = 0;
    async function load() {
      const ticket = ++version;
      lastRecheckAt = Date.now();
      try {
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        const session = data.session
          ? await prepareSupabaseSession(data.session)
          : null;
        if (!session) clearSupabaseAppSession();
        if (!disposed && ticket === version) {
          setState({
            session,
            loading: false,
            error: "",
            networkDegraded: false,
          });
        }
      } catch (error) {
        if (disposed || ticket !== version) return;
        const kind = classifyAuthSessionError(error);
        if (kind === "transient_network") {
          recordAuthTransientNetworkError();
          const retained = getSupabaseAppSession();
          setState((prev) => {
            const preserved = retained ?? prev.session;
            if (preserved) {
              return {
                session: preserved,
                loading: false,
                error: "",
                networkDegraded: true,
              };
            }
            return {
              session: null,
              loading: false,
              error: getAccessErrorMessage(error),
              networkDegraded: true,
            };
          });
        } else {
          clearSupabaseAppSession();
          setState({
            session: null,
            loading: false,
            error: getAccessErrorMessage(error),
            networkDegraded: false,
          });
        }
      }
    }
    refreshRef.current = load;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, next) => {
      const previous = getSupabaseAppSession();
      if (!next || (previous && previous.user.authUserId !== next.user.id)) {
        clearSupabaseAppSession();
        if (!disposed) {
          setState({
            session: null,
            loading: true,
            error: "",
            networkDegraded: false,
          });
        }
      }
      queueMicrotask(() => {
        if (!disposed) void load();
      });
    });
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRecheckAt < VISIBILITY_RECHECK_COOLDOWN_MS) return;
      void load();
    };
    const onOnline = () => {
      void load();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    void load();
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      disposed = true;
      version++;
      subscription.unsubscribe();
    };
  }, []);
  return { ...state, refresh: () => refreshRef.current() };
}
