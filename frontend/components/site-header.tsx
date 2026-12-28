import Link from "next/link";

export function SiteHeader() {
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
        <form className="header-search" action="/" method="get" role="search">
          <span aria-hidden="true">⌕</span>
          <label className="sr-only" htmlFor="header-query">Search schemes</label>
          <input id="header-query" name="q" placeholder="Search schemes, benefits, or keywords" />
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
        <Link href="/profile">Profile &amp; saved</Link>
      </div>
    </header>
  );
}
