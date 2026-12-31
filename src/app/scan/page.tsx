"use client";

import React, { useState } from "react";
import {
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
  Trash2,
  Volume2,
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
    report,
    isScanning,
    scanStages,
    isMicChecking,
    micError,
    selectPreset,
    selectCategory,
    runFullScan,
    addManualFault,
    removeFault,
    runMicCheck,
    saveCurrentSnapshot,
  } = useScan2Fix();

  const [manualCodeInput, setManualCodeInput] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const completedStages = scanStages.filter((s) => s.status === "done").length;
  const progressPct = Math.round((completedStages / scanStages.length) * 100);

  const suggestedCodes = FAULT_CODE_DATABASE.filter(
    (f) =>
      f.applianceCategory === activeAppliance.category ||
      f.applianceCategory === "universal"
  ).slice(0, 5);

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

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-emerald-400">
            <ApplianceIcon category={activeAppliance.category} className="w-3.5 h-3.5" />
            Universal Electrical & Vehicle Deep Scanner
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50 mt-1">
            Scan2Fix — {activeAppliance.name}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Runs the 6-stage power signature sweep, earth-leakage safety check, error/blink/OBD fault decoder, acoustic hum test, and 8-subsystem health rubric.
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
            {isScanning ? "Scanning Appliance..." : "Run Complete Deep Scan"}
          </button>

          <button
            type="button"
            disabled={isMicChecking}
            onClick={() => void runMicCheck()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-medium border border-sky-500/30"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700"
          >
            <Save className="w-3.5 h-3.5" />
            Save Snapshot
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            Print PDF
          </button>
        </div>
      </div>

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

      {/* Fault Code / Blink Decoder + Safety & Acoustic Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Active Faults & Manual Code Decoder */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Fault Code, LED Blink & OBD-II Decoder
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
              placeholder="Enter display/blink/OBD code (e.g. E4, BLINK-6, OE, P0300)"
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
              No active electrical, display, blink, or OBD-II fault codes detected.
            </div>
          ) : (
            <div className="space-y-2.5">
              {report.faults.map((fault, idx) => (
                <div
                  key={`${fault.code}-${idx}`}
                  className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3.5 space-y-1.5"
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
                      title="Remove fault"
                      className="no-print text-slate-500 hover:text-rose-300 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-100">
                    {fault.title}
                  </div>
                  <div className="text-[11px] text-slate-400">{fault.symptoms}</div>
                  <div className="text-[11px] text-amber-300/90 pt-0.5">
                    Safety: {fault.safetyWarning}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Safety Readiness & Acoustic Signature */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              Electrical Safety & Readiness Monitors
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

          {/* Acoustic Signature Panel */}
          {report.acoustic && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  <Volume2 className="w-4 h-4 text-sky-400" />
                  Acoustic / Vibration Signature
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

      {/* Complete 14-Metric Universal Sensor Inventory Table */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Complete Electrical Telemetry Inventory ({TELEMETRY_METRICS.length} Channels)
            </h2>
            <p className="text-xs text-slate-400">
              Raw bus frame, decoded metric, safe operating bounds, and live pass/warn/fail evaluation.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400 uppercase text-[11px] tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">Reg</th>
                <th className="px-4 py-3">Electrical / Thermal Channel</th>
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
