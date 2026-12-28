"use client";

import {
  EMPTY_SAVED_SCHEMES,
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
  const savedSchemes = useStoredValue("sevarth:v1:saved-schemes", EMPTY_SAVED_SCHEMES);
  const saved = savedSchemes.includes(slug);

  async function toggleSaved() {
    const current = getSavedSchemes();
    const next = current.includes(slug)
      ? current.filter((item) => item !== slug)
      : [...current, slug];
    setSavedSchemes(next);
    await syncWorkspaceValue("savedSchemes", next);
  }

  return (
    <button
      type="button"
      className={`button button-save ${saved ? "is-saved" : ""} ${className}`}
      aria-pressed={saved}
      onClick={() => {
        void toggleSaved();
      }}
    >
      <span aria-hidden="true">{saved ? "★" : "☆"}</span>
      {saved ? "Saved" : "Save scheme"}
    </button>
  );
}
