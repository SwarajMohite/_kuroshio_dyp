"use client";

import { useEffect } from "react";

const STYLE_ID = "sevarth-lk-custom-css";

const CUSTOM_CSS = `
/* ── Sevarth Custom CSS for LiveKit Voice Assistant Button & Talking Popup ── */

@keyframes sevarth-lk-pulse {
  0% {
    transform: scale(1);
    opacity: 0.72;
  }
  100% {
    transform: scale(1.52);
    opacity: 0;
  }
}

@keyframes sevarth-lk-float-glow {
  0%, 100% {
    box-shadow:
      0 0 24px rgba(20, 184, 166, 0.42),
      0 12px 28px -6px rgba(7, 26, 46, 0.65),
      inset 0 1px 1px rgba(255, 255, 255, 0.45);
  }
  50% {
    box-shadow:
      0 0 38px rgba(56, 189, 248, 0.58),
      0 14px 34px -6px rgba(7, 26, 46, 0.72),
      inset 0 1px 2px rgba(255, 255, 255, 0.6);
  }
}

/* Circular floating voice assistant button ONLY (never touch mic dropdown inside popup) */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded] {
  width: 58px !important;
  height: 58px !important;
  right: 20px !important;
  bottom: 20px !important;
  padding: 0 !important;
  border-radius: 9999px !important;
  border: 1.5px solid rgba(255, 255, 255, 0.48) !important;
  background: transparent !important;
  overflow: visible !important;
  cursor: pointer !important;
  transition: transform 220ms cubic-bezier(0.16, 1, 0.3, 1),
              box-shadow 220ms ease,
              filter 220ms ease !important;
  animation: sevarth-lk-float-glow 3.6s ease-in-out infinite !important;
}

[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded]:hover {
  transform: translateY(-2px) scale(1.07) !important;
  box-shadow:
    0 0 44px rgba(45, 212, 191, 0.68),
    0 18px 40px -6px rgba(7, 26, 46, 0.78),
    inset 0 1px 2px rgba(255, 255, 255, 0.65) !important;
}

[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded]:active {
  transform: scale(0.97) !important;
}

/* Expanding teal sonar ring when closed */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="false"]::after {
  content: "";
  position: absolute;
  inset: -2px;
  border-radius: 9999px;
  border: 1.5px solid rgba(94, 234, 212, 0.72);
  pointer-events: none;
  animation: sevarth-lk-pulse 2.2s cubic-bezier(0, 0.2, 0.4, 1) infinite;
}

/* Glossy glass top-left highlight */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded]::before {
  content: "";
  position: absolute;
  top: 7px;
  left: 11px;
  width: 24px;
  height: 11px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.42);
  filter: blur(3px);
  transform: rotate(-18deg);
  pointer-events: none;
  z-index: 20;
}

/* Gradient orb surface (idle / closed) */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="false"] > div:first-child {
  border-radius: 9999px !important;
  background: radial-gradient(
    circle at 28% 24%,
    #99f6e4 0%,
    #14b8a6 28%,
    #0284c7 62%,
    #0a2540 100%
  ) !important;
  color: #38bdf8 !important;
}

/* Icon wrapper centered cleanly with white glow */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="false"] > div:nth-child(2) {
  background: transparent !important;
}

[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded] svg {
  color: #ffffff !important;
  stroke: #ffffff !important;
  filter: drop-shadow(0 1px 4px rgba(7, 26, 46, 0.45));
}

[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded] img {
  border-radius: 9999px !important;
  filter: drop-shadow(0 2px 6px rgba(7, 26, 46, 0.4));
}

/* Active / connected button (red close orb with soft glow) */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="true"] > div:nth-child(2) {
  border-radius: 9999px !important;
  background: radial-gradient(
    circle at 30% 25%,
    #f87171 0%,
    #dc2626 60%,
    #7f1d1d 100%
  ) !important;
  box-shadow: inset 0 1px 2px rgba(255, 255, 255, 0.35) !important;
}

[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="true"] {
  animation: none !important;
  box-shadow:
    0 0 28px rgba(239, 68, 68, 0.45),
    0 12px 30px -6px rgba(7, 26, 46, 0.72) !important;
}

/* ── Talking Popup Card (CSS-only visual polish, zero function changes) ── */
[data-embed-popup] .fixed.right-4.bottom-20 {
  right: 20px !important;
  bottom: 92px !important;
}

[data-embed-popup] .fixed.right-4.bottom-20 > div {
  border-radius: 28px !important;
  border: 1px solid rgba(125, 211, 252, 0.24) !important;
  background:
    radial-gradient(ellipse 90% 55% at 50% 0%, rgba(14, 165, 233, 0.28), transparent 65%),
    radial-gradient(ellipse 70% 45% at 85% 100%, rgba(20, 184, 166, 0.2), transparent 65%),
    linear-gradient(180deg, #071a2e 0%, #0a2540 55%, #071d33 100%) !important;
  box-shadow:
    0 28px 72px -14px rgba(4, 16, 32, 0.78),
    inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
  backdrop-filter: blur(18px) !important;
}

/* Let midnight-navy glass show behind the audio bars (keeps error overlay opaque) */
[data-embed-popup] .fixed.right-4.bottom-20 > div > section {
  background: transparent !important;
}

/* Glowing animated audio bars inside the talking popup */
[data-embed-popup] [data-lk-index] {
  background: rgba(148, 163, 184, 0.24) !important;
  border-radius: 9999px !important;
  transition: background-color 180ms ease, box-shadow 180ms ease, transform 180ms ease !important;
}

[data-embed-popup] [data-lk-index][data-lk-highlighted="true"] {
  background: linear-gradient(180deg, #5eead4 0%, #38bdf8 55%, #0284c7 100%) !important;
  box-shadow:
    0 0 18px rgba(45, 212, 191, 0.65),
    0 0 36px rgba(56, 189, 248, 0.35) !important;
}

/* Subtle bottom control bar surface inside popup */
[data-embed-popup] .fixed.right-4.bottom-20 .relative.mx-auto.max-w-2xl.bg-background {
  background: transparent !important;
}

/* Keep connecting spinner ring sleek */
[data-embed-popup] button.fixed.right-4.bottom-4[aria-expanded="true"] > div:first-child {
  border-radius: 9999px !important;
}

/* Soft sky-tinted control bar borders inside popup */
[data-embed-popup] .fixed.right-4.bottom-20 .border {
  border-color: rgba(125, 211, 252, 0.18) !important;
}

/* Make the pre-connect "Listening…" hint soft sky-tinted */
[data-embed-popup] p[aria-hidden] {
  color: rgba(186, 230, 253, 0.88) !important;
}
`;

export function LiveKitCssOverride() {
  useEffect(() => {
    const inject = () => {
      const host = document.getElementById("lk-embed-wrapper");
      const shadow = host?.shadowRoot;
      if (!shadow) return false;
      const existing = shadow.getElementById(STYLE_ID);
      if (existing) {
        existing.textContent = CUSTOM_CSS;
        return true;
      }
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CUSTOM_CSS;
      shadow.appendChild(style);
      return true;
    };

    if (inject()) return;

    const observer = new MutationObserver(() => {
      if (inject()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: false });

    const interval = window.setInterval(() => {
      if (inject()) {
        window.clearInterval(interval);
        observer.disconnect();
      }
    }, 250);

    return () => {
      observer.disconnect();
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
