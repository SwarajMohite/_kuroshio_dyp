"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "../lib/auth-context";
import { getSupabaseConfigError } from "../lib/supabase";

export function AuthModal() {
  const {
    authModalOpen,
    authModalReason,
    closeAuthModal,
    signIn,
    signUp,
    resendConfirmation,
  } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [canResendConfirmation, setCanResendConfirmation] = useState(false);

  if (!authModalOpen) return null;

  const configError = getSupabaseConfigError();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInfo("");
    setCanResendConfirmation(false);
    setBusy(true);
    try {
      if (mode === "signin") {
        const res = await signIn(email.trim(), password);
        if (res.error) setError(res.error);
        if (res.needsEmailConfirmation) setCanResendConfirmation(true);
      } else {
        const res = await signUp(email.trim(), password, fullName.trim());
        if (res.error) {
          setError(res.error);
        } else if (res.needsEmailConfirmation) {
          setInfo(
            "Verification email sent. Confirm your email address, then sign in.",
          );
          setCanResendConfirmation(true);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (!email.trim()) {
      setError("Enter your email address first to resend verification.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await resendConfirmation(email.trim());
      if (res.error) {
        setError(res.error);
      } else {
        setInfo("Verification email re-sent. Check your inbox and spam folder.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/50 backdrop-blur-[3px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-[0_24px_60px_-15px_rgba(10,37,64,0.3)]">
        <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-gov-sky text-gov-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                verified_user
              </span>
            </span>
            <div>
              <h2 id="auth-modal-title" className="font-headline text-lg font-bold text-navy leading-snug">
                {mode === "signin" ? "Sign in to Sevarth" : "Create citizen account"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sync saved schemes &amp; your Document Vault securely
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setError("");
              setInfo("");
              setCanResendConfirmation(false);
              closeAuthModal();
            }}
            aria-label="Close dialog"
            className="text-slate-400 hover:text-navy hover:bg-slate-100 p-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <div className="p-6 flex flex-col gap-4">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-relaxed">
            {authModalReason ||
              "Guest Mode lets you browse schemes, use Sahayak AI, and save checklists locally. Sign in to save personal details and your Document Vault across devices."}
          </div>

          {configError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-warning-container text-on-warning-container border border-amber-200 text-xs font-medium"
            >
              <strong>Missing Supabase Configuration:</strong> {configError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/60">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
                setInfo("");
                setCanResendConfirmation(false);
              }}
              className={`py-2 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                mode === "signin"
                  ? "bg-white text-navy shadow-xs"
                  : "text-slate-500 hover:text-navy"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError("");
                setInfo("");
                setCanResendConfirmation(false);
              }}
              className={`py-2 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                mode === "signup"
                  ? "bg-white text-navy shadow-xs"
                  : "text-slate-500 hover:text-navy"
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-light-error-container border border-red-200 text-light-on-error-container text-xs font-medium">
              {error}
            </div>
          )}
          {info && (
            <div className="p-3 rounded-xl bg-success-container border border-emerald-200 text-on-success-container text-xs font-medium">
              {info}
            </div>
          )}

          {canResendConfirmation && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResend()}
              className="self-start text-xs font-semibold text-gov-primary hover:underline cursor-pointer disabled:opacity-50"
            >
              Resend verification email →
            </button>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {mode === "signup" && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-navy mb-1.5">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ramesh Patil"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-navy placeholder:text-slate-400"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-navy mb-1.5">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="citizen@example.com"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-navy placeholder:text-slate-400"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-navy mb-1.5">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-navy placeholder:text-slate-400"
              />
            </div>

            <button
              type="submit"
              disabled={busy || Boolean(configError)}
              className="mt-2 h-11 px-5 rounded-lg bg-navy text-white hover:bg-gov-primary disabled:opacity-60 text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              {busy
                ? "Please wait..."
                : mode === "signin"
                  ? "Sign In"
                  : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
