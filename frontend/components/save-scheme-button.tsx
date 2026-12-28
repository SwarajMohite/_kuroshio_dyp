"use client";

import { useEffect, useState } from "react";
import { getSavedSchemes, setSavedSchemes } from "../lib/storage";

export function SaveSchemeButton({
  slug,
  className = "",
}: {
  slug: string;
  className?: string;
}) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(getSavedSchemes().includes(slug));
  }, [slug]);

  function toggleSaved() {
    const current = getSavedSchemes();
    const next = current.includes(slug)
      ? current.filter((item) => item !== slug)
      : [...current, slug];
    setSavedSchemes(next);
    setSaved(!saved);
  }

  return (
    <button
      type="button"
      className={`button button-save ${saved ? "is-saved" : ""} ${className}`}
      aria-pressed={saved}
      onClick={toggleSaved}
    >
      <span aria-hidden="true">{saved ? "★" : "☆"}</span>
      {saved ? "Saved" : "Save scheme"}
    </button>
  );
}
