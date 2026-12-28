"use client";

import { useAuth } from "../lib/auth-context";
import {
  EMPTY_SAVED_SCHEMES,
  SAVED_KEY,
  getSavedSchemes,
  setSavedSchemes,
} from "../lib/storage";
import { useStoredValue } from "../lib/use-stored-value";
import { syncWorkspaceValue } from "../lib/supabase-workspace";

export function SaveSchemeButton({
  slug,
  className = "",
}: {
  slug: string;
  className?: string;
}) {
  const { showToast } = useAuth();
  const savedSchemes = useStoredValue(SAVED_KEY, EMPTY_SAVED_SCHEMES);
  const saved = savedSchemes.includes(slug);

  async function toggleSaved() {
    const current = getSavedSchemes();
    const next = current.includes(slug)
      ? current.filter((item) => item !== slug)
      : [...current, slug];
    setSavedSchemes(next);
    showToast(
      saved ? "Removed from Saved Schemes." : "Scheme saved to your list!",
    );
    await syncWorkspaceValue("savedSchemes", next);
  }

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved schemes" : "Save scheme"}
      onClick={() => void toggleSaved()}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-medium cursor-pointer transition-colors ${
        saved
          ? "bg-light-secondary-container text-light-on-secondary-container border-light-secondary"
          : "bg-light-surface text-gov-primary border-gov-primary hover:bg-gov-light"
      } ${className}`}
    >
      <span className="material-symbols-outlined text-base" aria-hidden="true">
        {saved ? "bookmark" : "bookmark_border"}
      </span>
      <span>{saved ? "Saved" : "Save"}</span>
    </button>
  );
}
