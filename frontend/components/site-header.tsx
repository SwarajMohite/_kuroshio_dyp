"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function SiteHeader() {
  const [query, setQuery] = useState("");
  const router = useRouter();

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    router.push(`/${params.size ? `?${params.toString()}` : ""}`);
  }

  return (
    <header className="site-header">
      <div className="header-main page-width">
        <Link href="/" className="brand" aria-label="Sevarth home">
          <span className="brand-mark" aria-hidden="true">S</span>
          <span>
            <strong>Sevarth</strong>
            <small>Citizen welfare, made clearer</small>
          </span>
        </Link>
        <form className="header-search" onSubmit={submitSearch} role="search">
          <span aria-hidden="true">⌕</span>
          <label className="sr-only" htmlFor="header-query">Search schemes</label>
          <input
            id="header-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search schemes, benefits, or keywords"
          />
          <button type="submit">Search</button>
        </form>
        <nav className="main-nav" aria-label="Main navigation">
          <Link href="/" className="nav-link">Browse</Link>
          <Link href="/#assistant" className="nav-link">Sahayak</Link>
          <Link href="/profile" className="nav-link nav-profile">My profile</Link>
        </nav>
      </div>
      <div className="mobile-nav page-width">
        <Link href="/">Browse schemes</Link>
        <Link href="/#assistant">Ask Sahayak</Link>
        <Link href="/profile">Profile & saved</Link>
      </div>
    </header>
  );
}
