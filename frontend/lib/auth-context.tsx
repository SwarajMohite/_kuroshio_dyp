"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./supabase";
import { restoreWorkspace } from "./supabase-workspace";

export type Language = "en" | "hi";

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuest: boolean;
  authModalOpen: boolean;
  authModalReason: string;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signIn: (email: string, password: string) => Promise<{ error?: string }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<{ error?: string; needsEmailConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  language: Language;
  toggleLanguage: () => void;
  toastMessage: string | null;
  showToast: (message: string) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getSupabaseBrowserClient()));
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState("");
  const [language, setLanguage] = useState<Language>("en");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) {
      return;
    }

    let active = true;
    client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setLoading(false);
        void restoreWorkspace();
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    const { data: subscription } = client.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession ?? null);
        void restoreWorkspace();
      },
    );

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const openAuthModal = useCallback((reason = "") => {
    setAuthModalReason(reason);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthModalReason("");
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const client = getSupabaseBrowserClient();
      if (!client) return { error: "Supabase is not configured." };
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message };
      setAuthModalOpen(false);
      showToast("Signed in! Your profile and saved items are synced.");
      return {};
    },
    [showToast],
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string) => {
      const client = getSupabaseBrowserClient();
      if (!client) return { error: "Supabase is not configured." };
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName.trim() || undefined,
          },
        },
      });
      if (error) return { error: error.message };
      if (!data.session) {
        showToast("Account created! Please check your email to confirm.");
        return { needsEmailConfirmation: true };
      }
      setAuthModalOpen(false);
      showToast("Account created and signed in!");
      return {};
    },
    [showToast],
  );

  const signOut = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    await client.auth.signOut();
    showToast("Signed out. You are now in Guest Mode.");
  }, [showToast]);

  const toggleLanguage = useCallback(() => {
    setLanguage((prev) => {
      const next = prev === "en" ? "hi" : "en";
      showToast(
        next === "hi"
          ? "भाषा हिंदी में बदली गई (शीर्षक और मुख्य पाठ)"
          : "Language switched to English",
      );
      return next;
    });
  }, [showToast]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      isGuest: !session?.user,
      authModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signIn,
      signUp,
      signOut,
      language,
      toggleLanguage,
      toastMessage,
      showToast,
    }),
    [
      session,
      loading,
      authModalOpen,
      authModalReason,
      openAuthModal,
      closeAuthModal,
      signIn,
      signUp,
      signOut,
      language,
      toggleLanguage,
      toastMessage,
      showToast,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-md bg-navy text-on-navy px-5 py-3.5 rounded shadow-lg font-body text-sm border border-gov-sky"
        >
          {toastMessage}
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
