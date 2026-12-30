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
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-all shrink-0 ${
        saved
          ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
          : "bg-white text-slate-600 border-slate-200 hover:border-gov-primary hover:text-gov-primary hover:bg-gov-sky/50"
      } ${className}`}
    >
      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
        {saved ? "bookmark" : "bookmark_border"}
      </span>
      <span>{saved ? "Saved" : "Save"}</span>
    </button>
  );
}
