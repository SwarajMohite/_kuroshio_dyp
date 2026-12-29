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
import { clearAccountWorkspace, restoreWorkspace } from "./supabase-workspace";

export type Language =
  | "en"
  | "hi"
  | "mr"
  | "ta"
  | "te"
  | "kn"
  | "bn"
  | "gu"
  | "pa"
  | "ml"
  | "or";

export const SUPPORTED_LANGUAGES: Array<{ code: Language; label: string }> = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिंदी (Hindi)" },
  { code: "mr", label: "मराठी (Marathi)" },
  { code: "ta", label: "தமிழ் (Tamil)" },
  { code: "te", label: "తెలుగు (Telugu)" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)" },
  { code: "bn", label: "বাংলা (Bengali)" },
  { code: "gu", label: "ગુજરાતી (Gujarati)" },
  { code: "pa", label: "ਪੰਜਾਬੀ (Punjabi)" },
  { code: "ml", label: "മലയാളം (Malayalam)" },
  { code: "or", label: "ଓଡ଼ିଆ (Odia)" },
];

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuest: boolean;
  authModalOpen: boolean;
  authModalReason: string;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signIn: (
    email: string,
    password: string,
  ) => Promise<{ error?: string; code?: string }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<{ error?: string; code?: string; needsEmailConfirmation?: boolean }>;
  resendSignupConfirmation: (email: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  toastMessage: string | null;
  showToast: (message: string) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function triggerGoogleTranslate(lang: Language) {
  if (typeof document === "undefined") return;
  const value = lang === "en" ? "/en/en" : `/en/${lang}`;
  document.cookie = `googtrans=${value}; path=/`;
  const combo = document.querySelector<HTMLSelectElement>(".goog-te-combo");
  if (combo) {
    combo.value = lang;
    combo.dispatchEvent(new Event("change"));
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getSupabaseBrowserClient()));
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState("");
  const [language, setLanguageState] = useState<Language>("en");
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
      .then(({ data, error }) => {
        if (!active) return;
        if (error) showToast(`Could not check your sign-in session: ${error.message}`);
        setSession(data.session ?? null);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (active) {
          setLoading(false);
          showToast(
            reason instanceof Error
              ? `Could not contact Supabase Auth: ${reason.message}`
              : "Could not contact Supabase Auth. Check your connection and try again.",
          );
        }
      });

    const { data: subscription } = client.auth.onAuthStateChange(
      (event, nextSession) => {
        setSession(nextSession ?? null);
        if (event === "SIGNED_OUT") {
          clearAccountWorkspace();
          return;
        }
        if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
          window.setTimeout(() => void restoreWorkspace(), 0);
        }
      },
    );

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [showToast]);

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
      if (!client) return { error: "Sign in is currently unavailable." };
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) return { error: error.message, code: error.code };
      setAuthModalOpen(false);
      showToast("Signed in! Your profile and saved items are synced.");
      return {};
    },
    [showToast],
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName: string) => {
      const client = getSupabaseBrowserClient();
      if (!client) return { error: "Sign up is currently unavailable." };
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName.trim() || undefined,
          },
        },
      });
      if (error) return { error: error.message, code: error.code };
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

  const resendSignupConfirmation = useCallback(async (email: string) => {
    const client = getSupabaseBrowserClient();
    if (!client) return { error: "Email confirmation is currently unavailable." };
    const { error } = await client.auth.resend({
      type: "signup",
      email: email.trim(),
    });
    return error ? { error: error.message } : {};
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    try {
      const { error } = await client.auth.signOut();
      if (error) {
        showToast(`Could not sign out: ${error.message}`);
        return;
      }
      showToast("Signed out. You are now in Guest Mode.");
    } catch (reason) {
      showToast(
        reason instanceof Error
          ? `Could not sign out: ${reason.message}`
          : "Could not sign out. Check your connection and try again.",
      );
    }
  }, [showToast]);

  const setLanguage = useCallback(
    (lang: Language) => {
      setLanguageState(lang);
      triggerGoogleTranslate(lang);
      const found = SUPPORTED_LANGUAGES.find((l) => l.code === lang);
      showToast(`Language changed to ${found?.label ?? lang}`);
    },
    [showToast],
  );

  const toggleLanguage = useCallback(() => {
    setLanguage(language === "en" ? "hi" : "en");
  }, [language, setLanguage]);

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
      resendSignupConfirmation,
      signOut,
      language,
      setLanguage,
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
      resendSignupConfirmation,
      signOut,
      language,
      setLanguage,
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
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-6 sm:right-6 z-50 sm:max-w-md bg-navy text-on-navy px-4 py-3 sm:px-5 sm:py-3.5 rounded shadow-lg font-body text-sm border border-gov-sky"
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
