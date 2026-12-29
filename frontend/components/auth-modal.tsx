"use client";

import { FormEvent, useState } from "react";
import { useAuth } from "../lib/auth-context";

export function AuthModal() {
  const {
    authModalOpen,
    authModalReason,
    closeAuthModal,
    signIn,
    signUp,
    resendSignupConfirmation,
  } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [info, setInfo] = useState("");
  const [confirmationPending, setConfirmationPending] = useState(false);

  if (!authModalOpen) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setErrorCode("");
    setInfo("");
    setConfirmationPending(false);
    setBusy(true);
    try {
      if (mode === "signin") {
        const res = await signIn(email.trim(), password);
        if (res.error) {
          setError(res.error);
          setErrorCode(res.code ?? "");
          if (
            res.code === "email_not_confirmed" ||
            /email not confirmed/i.test(res.error)
          ) {
            setConfirmationPending(true);
            setInfo(
              "This account exists but Supabase has not confirmed its email. Resend the link below; email delivery depends on the project's SMTP settings.",
            );
          } else if (res.code === "invalid_credentials") {
            setInfo(
              "Supabase rejected this email/password pair. If the account was just created, confirm its email first. Passwords are securely hashed and cannot be read back from the database.",
            );
          }
        }
      } else {
        const res = await signUp(email.trim(), password, fullName.trim());
        if (res.error) {
          setError(res.error);
          setErrorCode(res.code ?? "");
        }
        else if (res.needsEmailConfirmation) {
          setConfirmationPending(true);
          setInfo(
            "Supabase created the account but requires email confirmation before password sign-in. If the message does not arrive, the project's Auth SMTP settings must be configured.",
          );
        }
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not contact Supabase Auth. Check your connection and try again.",
      );
      setErrorCode("");
    } finally {
      setBusy(false);
    }
  }

  async function handleResendConfirmation() {
    setError("");
    setErrorCode("");
    setBusy(true);
    try {
      const result = await resendSignupConfirmation(email);
      if (result.error) setError(result.error);
      else {
        setInfo(
          "Supabase accepted the resend request. Check your inbox and spam; delivery still depends on the project's Auth SMTP settings.",
        );
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not request another confirmation email.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-light-surface border border-gov-grey rounded shadow-xl">
        <div className="bg-navy text-on-navy px-4 py-4 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-gov-teal" aria-hidden="true">
              verified_user
            </span>
            <h2 id="auth-modal-title" className="font-headline text-base sm:text-lg font-semibold">
              {mode === "signin" ? "Sign In to Sevarth" : "Create Citizen Account"}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close dialog"
            className="text-gov-sky hover:text-on-navy p-1 rounded"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        <div className="p-4 sm:p-6 flex flex-col gap-4">
          <div className="p-3 rounded bg-gov-light border border-gov-grey text-sm text-gov-text">
            {authModalReason ||
              "Guest Mode lets you browse schemes, use Sahayak AI, and save checklists locally. Sign in to save personal details & your Document Vault in Supabase."}
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded bg-gov-light border border-gov-grey">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setError("");
                setErrorCode("");
                setInfo("");
                setConfirmationPending(false);
              }}
              className={`py-2 rounded text-sm font-semibold transition-colors ${
                mode === "signin"
                  ? "bg-gov-primary text-on-gov-primary"
                  : "text-gov-text hover:bg-light-surface"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError("");
                setErrorCode("");
                setInfo("");
                setConfirmationPending(false);
              }}
              className={`py-2 rounded text-sm font-semibold transition-colors ${
                mode === "signup"
                  ? "bg-gov-primary text-on-gov-primary"
                  : "text-gov-text hover:bg-light-surface"
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="p-3 rounded bg-light-error-container text-light-on-error-container text-sm font-medium">
              {error}
              {errorCode && (
                <span className="mt-1 block text-xs">Supabase code: {errorCode}</span>
              )}
            </div>
          )}
          {info && (
            <div className="p-3 rounded bg-success-container text-on-success-container text-sm font-medium">
              {info}
            </div>
          )}
          {confirmationPending && (
            <button
              type="button"
              onClick={() => void handleResendConfirmation()}
              disabled={busy || !email.trim()}
              className="min-h-11 rounded border border-gov-primary px-4 py-2 text-sm font-semibold text-gov-primary hover:bg-gov-light disabled:opacity-60"
            >
              Resend confirmation email
            </button>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            {mode === "signup" && (
              <div>
                <label htmlFor="auth-name" className="block text-sm font-semibold text-navy mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ramesh Patil"
                  className="w-full h-11 px-3 rounded border border-input-border bg-light-surface text-gov-text focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-semibold text-navy mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="citizen@example.com"
                className="w-full h-11 px-3 rounded border border-input-border bg-light-surface text-gov-text focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-sm font-semibold text-navy mb-1">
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
                className="w-full h-11 px-3 rounded border border-input-border bg-light-surface text-gov-text focus:outline-none focus:border-gov-primary focus-visible:ring-2 focus-visible:ring-gov-primary"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mt-2 h-11 px-5 rounded bg-gov-primary text-on-gov-primary hover:bg-navy disabled:opacity-60 font-semibold transition-colors"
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
