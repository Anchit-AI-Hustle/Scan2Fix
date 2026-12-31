"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bluetooth,
  Camera,
  CheckCircle2,
  Download,
  Loader2,
  Mic,
  Plus,
  Printer,
  Save,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";
import {
  APPLIANCE_CATEGORIES,
  FAULT_CODE_DATABASE,
  SIMULATOR_PRESETS,
  TELEMETRY_METRICS,
} from "@/lib/diagnostics/catalog";
import { formatInrRange } from "@/lib/diagnostics/engine";
import { ApplianceIcon } from "@/components/ApplianceIcon";

export default function UniversalScannerPage() {
  const {
    activePresetId,
    activeAppliance,
    bleProfile,
    report,
    isScanning,
    scanStages,
    isFixing,
    fixHistory,
    isMicChecking,
    micError,
    selectPreset,
    selectCategory,
    connectBle,
    runFullScan,
    applyDirectFix,
    applyAllAutoFixes,
    addManualFault,
    removeFault,
    runMicCheck,
    saveCurrentSnapshot,
  } = useScan2Fix();

  const [manualCodeInput, setManualCodeInput] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const completedStages = scanStages.filter((s) => s.status === "done").length;
  const progressPct = Math.round((completedStages / scanStages.length) * 100);

  const autoFixableFaults = report.faults.filter((f) => Boolean(f.autoFixAction));

  const suggestedCodes = FAULT_CODE_DATABASE.filter(
    (f) =>
      f.applianceCategory === activeAppliance.category ||
      f.applianceCategory === "universal"
  ).slice(0, 6);

  const handleAddCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCodeInput.trim()) return;
    addManualFault(manualCodeInput);
    setManualCodeInput("");
  };

  const handleSaveSnapshot = async () => {
    const snap = await saveCurrentSnapshot();
    setSavedNotice(`Saved snapshot "${snap.label}" to local Appliance Vault.`);
    setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(report, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scan2fix-${activeAppliance.category}-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDevicePhoto = (file?: File) => {
    if (!file) return;
    setPhotoError(null);
    if (file.size > 12_000_000) {
      setPhotoError("Photo exceeds 12 MB. Choose a smaller JPEG, PNG, or WebP image.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setPhotoError("Could not read the selected device photo.");
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        setPhotoError("Could not prepare the device photo.");
        return;
      }
      const image = new Image();
      image.onerror = () => setPhotoError("The selected file is not a supported image.");
      image.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          setPhotoError("Could not prepare the device photo.");
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL("image/jpeg", 0.82);
        setPhotoPreview(compressed);
        sessionStorage.setItem("scan2fix-device-photo", compressed.split(",")[1]);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-emerald-400">
            <ApplianceIcon category={activeAppliance.category} className="w-3.5 h-3.5" />
            Universal Smart Device, Light, Appliance & Vehicle Scanner
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50 mt-1">
            Scan2Fix — {activeAppliance.name}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Detects power, LED flicker, thermal, BLE link/battery, earth-leakage, acoustic, and OBD-II issues — and applies direct fixes wherever possible.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void runFullScan()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs transition-colors"
          >
            {isScanning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ScanSearch className="w-4 h-4" />
            )}
            {isScanning ? "Scanning..." : "Run Deep Scan"}
          </button>

          <button
            type="button"
            onClick={() => void connectBle()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-semibold border border-sky-500/35"
          >
            <Bluetooth className="w-3.5 h-3.5" />
            Pair Any BLE Device
          </button>

          <button
            type="button"
            disabled={isMicChecking}
            onClick={() => void runMicCheck()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700"
          >
            {isMicChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            {isMicChecking ? "Listening..." : "Mic Hum Check"}
          </button>

          <button
            type="button"
            onClick={() => void handleSaveSnapshot()}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF
          </button>
          <label className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800 cursor-pointer">
            <Camera className="w-3.5 h-3.5" />
            Device Photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              capture="environment"
              className="hidden"
              onChange={(event) => handleDevicePhoto(event.target.files?.[0])}
            />
          </label>
        </div>
      </div>

      {(photoPreview || photoError) && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 flex flex-wrap items-center justify-between gap-4">
          {photoPreview ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photoPreview} alt="Uploaded device" className="h-20 w-32 object-cover rounded-xl border border-slate-700" />
              <div className="flex-1 min-w-48">
                <div className="text-xs font-semibold text-slate-100">Device photo prepared</div>
                <div className="text-[11px] text-slate-400 mt-1">JPEG resized locally. Open Agent Mode to ask about it.</div>
              </div>
              <Link href="/agent" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold">
                Open Agent
              </Link>
            </>
          ) : (
            <div className="text-xs text-rose-300">{photoError}</div>
          )}
        </section>
      )}

      {/* Connected Real BLE Device GATT Profile Card */}
      {bleProfile && (
        <section className="rounded-2xl border border-sky-500/40 bg-sky-950/20 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
              <Bluetooth className="w-4 h-4" />
              Live Bluetooth Device Paired: {bleProfile.name}
            </div>
            <div className="text-[11px] font-mono text-slate-300 flex flex-wrap gap-3">
              {bleProfile.manufacturer && <span>Mfr: {bleProfile.manufacturer}</span>}
              {bleProfile.model && <span>Model: {bleProfile.model}</span>}
              {bleProfile.firmware && <span>FW: {bleProfile.firmware}</span>}
              <span>Latency: {bleProfile.handshakeMs} ms</span>
              {bleProfile.batteryPct !== null && bleProfile.batteryPct !== undefined && (
                <span>Battery: {bleProfile.batteryPct}%</span>
              )}
              <span>Writable Control Chars: {bleProfile.writableCharacteristics}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bleProfile.services.map((s) => (
              <span
                key={s}
                className="px-2 py-0.5 rounded-md bg-slate-900 border border-sky-500/30 text-[10px] font-mono text-sky-200"
              >
                {s}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* One-Click Direct Auto-Fix Banner */}
      {autoFixableFaults.length > 0 && (
        <section className="no-print rounded-2xl border border-emerald-500/45 bg-emerald-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300 shrink-0">
              <Wand2 className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-emerald-200">
                {autoFixableFaults.length} Detected Issue(s) Can Be Fixed Directly Right Now
              </div>
              <p className="text-xs text-emerald-200/80 mt-0.5">
                Scan2Fix can send live reset/calibration commands ({autoFixableFaults.map((f) => f.code).join(", ")}) directly to resolve driver flicker, thermal throttling, BLE link lag, or stuck states.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isFixing}
            onClick={() => void applyAllAutoFixes()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs shrink-0 transition-colors"
          >
            {isFixing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            {isFixing ? "Applying Direct Fixes..." : "Auto-Fix All Directly"}
          </button>
        </section>
      )}

      {/* Direct Fix Verification Log */}
      {fixHistory.length > 0 && (
        <section className="rounded-2xl border border-emerald-500/30 bg-slate-900/70 p-4 space-y-2">
          <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            Direct Fixes Applied ({fixHistory.length}) — Current Health Score: {report.overallScore}/100 ({report.grade})
          </div>
          <div className="space-y-1.5">
            {fixHistory.slice(0, 4).map((fx, i) => (
              <div
                key={`${fx.faultCode}-${i}`}
                className="rounded-lg bg-slate-950/70 border border-slate-800 px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <div>
                  <span className="font-mono font-bold text-emerald-300 mr-2">
                    {fx.faultCode}
                  </span>
                  <span className="text-slate-200">{fx.summary}</span>
                </div>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {fx.commandSent}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quick Target Appliance & Scenario Switcher */}
      <div className="no-print rounded-2xl border border-slate-800 bg-slate-900/50 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {APPLIANCE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => selectCategory(cat.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                activeAppliance.category === cat.id
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : "bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-100"
              }`}
            >
              <ApplianceIcon category={cat.id} className="w-3.5 h-3.5" />
              {cat.shortLabel}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-slate-400">Scenario:</span>
          <select
            value={activePresetId}
            onChange={(e) => selectPreset(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            {SIMULATOR_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          {savedNotice}
        </div>
      )}

      {micError && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          Mic Acoustic Check: {micError}
        </div>
      )}

      {/* 6-Stage Animated Scan Progress */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            6-Stage Universal Diagnostic Workflow
          </h2>
          <span className="font-mono tabular-nums text-xs text-emerald-300">
            {progressPct}% Complete
          </span>
        </div>

        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {scanStages.map((stage) => (
            <div
              key={stage.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                stage.status === "done"
                  ? "border-emerald-500/35 bg-emerald-500/10"
                  : stage.status === "active"
                  ? "border-amber-500/40 bg-amber-500/10"
                  : "border-slate-800 bg-slate-950/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">
                  {stage.id}. {stage.label}
                </span>
                {stage.status === "done" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : stage.status === "active" ? (
                  <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-slate-700" />
                )}
              </div>
              <p className="text-[11px] font-mono text-slate-400 mt-1.5">
                {stage.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Fault Code / Blink / BLE Decoder + Safety Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Detected Issues, Blink & BLE Fault Decoder
            </h2>
            <span className="text-xs font-mono text-slate-400">
              {report.faults.length} active
            </span>
          </div>

          <form onSubmit={handleAddCode} className="no-print flex gap-2">
            <input
              type="text"
              value={manualCodeInput}
              onChange={(e) => setManualCodeInput(e.target.value)}
              placeholder="Enter code (e.g. LED-FLICKER, BT-DROP, E4, BLINK-6, P0300)"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Decode
            </button>
          </form>

          <div className="no-print flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 mr-1">Quick decode:</span>
            {suggestedCodes.map((fc) => (
              <button
                key={fc.code}
                type="button"
                onClick={() => addManualFault(fc.code)}
                className="px-2 py-0.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-300"
              >
                +{fc.code}
              </button>
            ))}
          </div>

          {report.faults.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center gap-3 text-xs text-emerald-200">
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
              Zero active electrical, smart-light, Bluetooth, or OBD-II fault codes.
            </div>
          ) : (
            <div className="space-y-2.5">
              {report.faults.map((fault, idx) => (
                <div
                  key={`${fault.code}-${idx}`}
                  className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ShieldAlert className="w-4 h-4 text-rose-400" />
                      <span className="font-mono font-bold text-rose-200 text-sm">
                        {fault.code}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-slate-800 text-slate-300 border border-slate-700">
                        {fault.source}
                      </span>
                      <span className="text-[11px] font-mono text-amber-300">
                        {formatInrRange(fault.estimatedCostInr)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFault(fault.code)}
                      title="Dismiss fault"
                      className="no-print text-slate-500 hover:text-rose-300 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-100">
                    {fault.title}
                  </div>
                  <div className="text-[11px] text-slate-400">{fault.symptoms}</div>

                  {fault.autoFixAction && (
                    <div className="no-print pt-1">
                      <button
                        type="button"
                        disabled={isFixing}
                        onClick={() =>
                          void applyDirectFix(
                            fault.autoFixAction!,
                            fault.code,
                            fault.autoFixLabel || fault.title
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        {fault.autoFixLabel || "Fix Directly Now"}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Safety Readiness & Acoustic Signature */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Electrical, Lighting & BLE Readiness Monitors
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono border ${
                report.readiness.alertActive
                  ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                  : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              }`}
            >
              ALERT: {report.readiness.alertActive ? "ACTIVE" : "CLEAR"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {report.readiness.checks.map((chk) => (
              <div
                key={chk.id}
                className="rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="text-slate-200 truncate font-medium">
                    {chk.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {chk.detail}
                  </div>
                </div>
                {!chk.supported ? (
                  <span className="text-[11px] font-mono text-slate-500">N/A</span>
                ) : chk.complete ? (
                  <span className="text-[11px] font-mono text-emerald-400">
                    PASS
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-amber-400">
                    CHECK
                  </span>
                )}
              </div>
            ))}
          </div>

          {report.acoustic && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  <Volume2 className="w-4 h-4 text-sky-400" />
                  Acoustic / Coil-Whine Signature
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border ${
                    report.acoustic.verdict === "normal"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                  }`}
                >
                  {report.acoustic.verdict}
                </span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
                <span>Peak: {report.acoustic.peakHz} Hz</span>
                <span>Level: {report.acoustic.rmsDb} dB</span>
              </div>
              <p className="text-[11px] text-slate-400">{report.acoustic.notes}</p>
            </div>
          )}
        </section>
      </div>

      {/* Complete 17-Channel Telemetry Inventory Table */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-sm font-semibold text-slate-100">
            Complete Electrical, Smart Light & BLE Telemetry ({TELEMETRY_METRICS.length} Channels)
          </h2>
          <p className="text-xs text-slate-400">
            Raw bus frame, decoded reading, safe factory limits, and live pass/warn/fail assessment.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Reg</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Raw Frame</th>
                <th className="px-4 py-3 text-right">Decoded Value</th>
                <th className="px-4 py-3 text-right">Normal Range</th>
                <th className="px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {TELEMETRY_METRICS.map((def) => {
                const reading = report.sensors[def.id];
                const status = reading?.status ?? "unsupported";
                const badgeClass =
                  status === "pass"
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    : status === "warn"
                    ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                    : status === "fail"
                    ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                    : "bg-slate-800 text-slate-400 border-slate-700";

                const normalRangeLabel =
                  activeAppliance.category === "car" && def.id === "V_AC"
                    ? "13.2 to 14.6 V"
                    : activeAppliance.category === "smart_bt" && def.id === "V_AC"
                    ? "4.7 to 5.3 V (USB)"
                    : `${def.normalMin} to ${def.normalMax} ${def.unit}`;

                return (
                  <tr
                    key={def.id}
                    className="hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-slate-400">
                      {def.code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-200 font-medium">{def.name}</div>
                      <div className="text-[11px] text-slate-500">{def.description}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-400">
                      {reading?.rawFrame ?? "--"}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-right font-semibold text-slate-100">
                      {reading?.value !== null && reading?.value !== undefined
                        ? `${reading.value} ${def.unit}`
                        : "--"}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-400">
                      {normalRangeLabel}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${badgeClass}`}
                      >
                        {status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
