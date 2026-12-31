"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, Check, Copy, ExternalLink, Smartphone } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const ANDROID_APK_URL =
  "https://github.com/Anchit-AI-Hustle/Scan2Fix/releases/download/android-latest/scan2fix.apk";
const IOS_IPA_URL =
  "https://github.com/Anchit-AI-Hustle/Scan2Fix/releases/download/ios-latest/scan2fix-unsigned.ipa";

export default function GetAppPage() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const siteAddress = "scan2fix.anchit-tandon.com";

  useEffect(() => {
    let active = true;
    const handleInstallAvailable = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    queueMicrotask(() => {
      if (!active) return;
      const standalone = window.matchMedia("(display-mode: standalone)").matches ||
        ("standalone" in window.navigator && window.navigator.standalone === true);
      setIsInstalled(standalone);
    });
    window.addEventListener("beforeinstallprompt", handleInstallAvailable);
    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", handleInstallAvailable);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) return;
    setActionError(null);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") setIsInstalled(true);
      setInstallPrompt(null);
    } catch {
      setActionError("Browser installation could not start. Use the browser menu to install Scan2Fix.");
    }
  };

  const copyAddress = async () => {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError("Clipboard access is unavailable. Copy the address shown below.");
    }
  };

  const primaryButtonClass =
    "inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400";
  const secondaryButtonClass =
    "inline-flex items-center gap-2 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-slate-900 to-slate-950 p-6 sm:p-9">
        <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-400/10 text-emerald-300">
          <Smartphone className="h-6 w-6" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Scan2Fix for mobile</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">Install the diagnostic app</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
          Install Scan2Fix from your browser for camera access, device scanning, repair guidance, and agent conversations.
          The web app stays up to date without reinstalling.
        </p>
      </header>

      <section className="grid gap-5 md:grid-cols-2">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">Android</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Recommended: install the web app. Use the APK only if you specifically need the Android wrapper.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {installPrompt ? (
              <button onClick={() => void install()} className={primaryButtonClass}>
                <Smartphone className="h-4 w-4" /> Install Scan2Fix
              </button>
            ) : isInstalled ? (
              <span className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
                <Check className="h-4 w-4" /> Installed
              </span>
            ) : (
              <span className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300">
                Chrome: menu, then Install app or Add to Home screen
              </span>
            )}
            <a className={secondaryButtonClass} href={ANDROID_APK_URL}>
              <ArrowDownToLine className="h-4 w-4" /> Android APK
            </a>
          </div>
          <p className="mt-4 text-xs leading-5 text-amber-300/90">
            APK builds are unsigned debug previews. Android may warn before installation, and each preview update must be installed manually.
          </p>
        </article>

        <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-lg font-semibold text-white">iPhone and iPad</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Open this page in Safari, tap Share, then choose Add to Home Screen. The installed web app receives updates from the website.
          </p>
          <ol className="mt-4 list-inside list-decimal space-y-2 text-sm text-slate-300">
            <li>Open this page in Safari.</li>
            <li>Tap the Share button.</li>
            <li>Choose Add to Home Screen, then tap Add.</li>
          </ol>
          <a className={`${secondaryButtonClass} mt-5`} href={IOS_IPA_URL}>
            <ArrowDownToLine className="h-4 w-4" /> Unsigned iOS package
          </a>
          <p className="mt-4 text-xs leading-5 text-amber-300/90">
            The IPA is an unsigned build for developers to sign. Installing it requires an Apple signing certificate and provisioning profile.
          </p>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="text-base font-semibold text-white">Open on another device</h2>
        <p className="mt-2 text-sm text-slate-400">Copy this address and open it on the phone or tablet you want to use.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <code className="rounded-lg bg-slate-950 px-3 py-2 text-sm text-emerald-300">{siteAddress}</code>
          <button onClick={() => void copyAddress()} className={secondaryButtonClass} aria-label="Copy website address">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy address"}
          </button>
          <Link className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white" href="/">
            Open Scan2Fix <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
        {actionError && <p role="alert" className="mt-3 text-sm text-rose-300">{actionError}</p>}
      </section>
    </div>
  );
}
