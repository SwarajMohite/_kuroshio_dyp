"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

declare global {
  interface Window {
    googleTranslateElementInit?: () => void;
    google?: {
      translate?: {
        TranslateElement?: new (
          options: {
            pageLanguage: string;
            includedLanguages: string;
            autoDisplay: boolean;
          },
          containerId: string,
        ) => void;
      };
    };
  }
}

export function GoogleTranslateWidget() {
  const pathname = usePathname();

  // Protect Material Symbols ligature text from being translated
  useEffect(() => {
    const protectIcons = () => {
      document
        .querySelectorAll(".material-symbols-outlined")
        .forEach((el) => {
          el.classList.add("notranslate");
          el.setAttribute("translate", "no");
        });
      document.body.style.top = "0px";
      document
        .querySelectorAll<HTMLElement>(
          ".VIpgJd-ZVi9od-ORHb-OEVmcd, .goog-te-banner-frame, body > .skiptranslate",
        )
        .forEach((el) => {
          el.style.display = "none";
        });
    };
    protectIcons();
    const timer = window.setInterval(protectIcons, 800);
    return () => window.clearInterval(timer);
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (document.getElementById("google-translate-script")) return;

    window.googleTranslateElementInit = () => {
      if (!window.google?.translate?.TranslateElement) return;
      new window.google.translate.TranslateElement(
        {
          pageLanguage: "en",
          includedLanguages: "en,hi,mr,ta,te,kn,bn,gu,pa,ml,or",
          autoDisplay: false,
        },
        "google_translate_element",
      );
    };

    const script = document.createElement("script");
    script.id = "google-translate-script";
    script.src =
      "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  return <div id="google_translate_element" className="hidden" aria-hidden="true" />;
}
