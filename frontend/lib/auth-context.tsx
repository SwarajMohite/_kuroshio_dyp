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
import { getSupabaseBrowserClient, getSupabaseConfigError } from "./supabase";
import { clearCloudSyncStatus, restoreWorkspace } from "./supabase-workspace";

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

type AuthActionResult = {
  error?: string;
  needsEmailConfirmation?: boolean;
};

type AuthContextValue = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isGuest: boolean;
  authModalOpen: boolean;
  authModalReason: string;
  openAuthModal: (reason?: string) => void;
  closeAuthModal: () => void;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<AuthActionResult>;
  resendConfirmation: (email: string) => Promise<{ error?: string }>;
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

function getEmailRedirectUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return `${window.location.origin}/profile`;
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

    async function initAuth() {
      if (!client) return;

      // Handle PKCE email confirmation / magic-link callbacks (?code=...) and URL auth errors
      if (typeof window !== "undefined") {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(
          window.location.hash.startsWith("#")
            ? window.location.hash.slice(1)
            : "",
        );
        const urlError =
          searchParams.get("error_description") ||
          hashParams.get("error_description") ||
          searchParams.get("error");
        if (urlError && active) {
          showToast(`Authentication notice: ${urlError}`);
        }

        const code = searchParams.get("code");
        if (code) {
          const { error: exchangeError } =
            await client.auth.exchangeCodeForSession(code);
          if (exchangeError && active) {
            showToast(`Email confirmation failed: ${exchangeError.message}`);
          } else if (active) {
            showToast("Email confirmed! You are now signed in.");
          }
          searchParams.delete("code");
          const cleanQuery = searchParams.toString();
          const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}${window.location.hash}`;
          window.history.replaceState({}, "", cleanUrl);
        }
      }

      try {
        const { data } = await client.auth.getSession();
        if (!active) return;
        setSession(data.session ?? null);
        setLoading(false);
        if (data.session) {
          void restoreWorkspace();
        }
      } catch {
        if (active) setLoading(false);
      }
    }

    void initAuth();

    const { data: subscription } = client.auth.onAuthStateChange(
      (event, nextSession) => {
        setSession(nextSession ?? null);
        // Never trigger restoreWorkspace on USER_UPDATED (which restoreWorkspace itself emits) or SIGNED_OUT
        if (
          nextSession &&
          (event === "SIGNED_IN" ||
            event === "TOKEN_REFRESHED" ||
            event === "INITIAL_SESSION")
        ) {
          void restoreWorkspace();
        } else if (event === "SIGNED_OUT") {
          clearCloudSyncStatus();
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
    async (email: string, password: string): Promise<AuthActionResult> => {
      const client = getSupabaseBrowserClient();
      if (!client) {
        return {
          error: getSupabaseConfigError() ?? "Sign in is currently unavailable.",
        };
      }
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        const unconfirmed = error.message
          .toLowerCase()
          .includes("email not confirmed");
        return {
          error: unconfirmed
            ? "Your email is not confirmed yet. Check your inbox or click 'Resend verification email' below."
            : error.message,
          needsEmailConfirmation: unconfirmed,
        };
      }
      setSession(data.session ?? null);
      setAuthModalOpen(false);
      void restoreWorkspace();
      showToast("Signed in! Your profile and saved items are synced.");
      return {};
    },
    [showToast],
  );

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      fullName: string,
    ): Promise<AuthActionResult> => {
      const client = getSupabaseBrowserClient();
      if (!client) {
        return {
          error: getSupabaseConfigError() ?? "Sign up is currently unavailable.",
        };
      }
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: getEmailRedirectUrl(),
          data: {
            full_name: fullName.trim() || undefined,
          },
        },
      });
      if (error) return { error: error.message };

      // Supabase returns identities: [] when the email is already registered under email-confirm mode
      if (
        data.user &&
        Array.isArray(data.user.identities) &&
        data.user.identities.length === 0
      ) {
        return {
          error:
            "An account with this email already exists. Switch to Sign In to log in.",
        };
      }

      if (!data.session) {
        showToast("Account created! Please check your email to confirm.");
        return { needsEmailConfirmation: true };
      }

      setSession(data.session);
      setAuthModalOpen(false);
      void restoreWorkspace();
      showToast("Account created and signed in!");
      return {};
    },
    [showToast],
  );

  const resendConfirmation = useCallback(
    async (email: string) => {
      const client = getSupabaseBrowserClient();
      if (!client) {
        return {
          error: getSupabaseConfigError() ?? "Email service is unavailable.",
        };
      }
      const { error } = await client.auth.resend({
        type: "signup",
        email,
        options: {
          emailRedirectTo: getEmailRedirectUrl(),
        },
      });
      if (error) return { error: error.message };
      showToast("Verification email re-sent! Check your inbox/spam folder.");
      return {};
    },
    [showToast],
  );

  const signOut = useCallback(async () => {
    const client = getSupabaseBrowserClient();
    setSession(null);
    clearCloudSyncStatus();
    if (client) {
      await client.auth.signOut({ scope: "local" }).catch(() => {});
    }
    showToast("Signed out. You are now in Guest Mode.");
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
      resendConfirmation,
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
      resendConfirmation,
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
