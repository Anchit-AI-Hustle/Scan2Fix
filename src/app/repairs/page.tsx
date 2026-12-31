"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
} from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";
import { formatInrRange } from "@/lib/diagnostics/engine";

export default function RepairsPage() {
  const {
    activeAppliance,
    report,
    isFixing,
    fixHistory,
    applyDirectFix,
    applyAllAutoFixes,
    clearAllFaults,
  } = useScan2Fix();
  const [confirmClear, setConfirmClear] = useState(false);

  const totalMin = report.repairs.reduce((s, r) => s + r.estimatedCostInr[0], 0);
  const totalMax = report.repairs.reduce((s, r) => s + r.estimatedCostInr[1], 0);
  const autoFixableCount = report.repairs.filter((r) => Boolean(r.autoFixAction)).length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
            Fix & Repair Optimizer — {activeAppliance.name}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Apply direct software/BLE/driver fixes instantly, or follow step-by-step DIY & Indian service cost estimates (INR) for hardware repairs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {autoFixableCount > 0 && (
            <button
              type="button"
              disabled={isFixing}
              onClick={() => void applyAllAutoFixes()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
            >
              {isFixing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Auto-Fix All ({autoFixableCount})
            </button>
          )}
          {report.repairs.length > 0 && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-mono text-amber-300">
              Est. Total: {formatInrRange([totalMin, totalMax])}
            </div>
          )}
          {report.faults.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Faults
            </button>
          )}
        </div>
      </div>

      {fixHistory.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-1.5">
          <div className="text-xs font-semibold text-emerald-200 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            Recently Applied Direct Fixes
          </div>
          {fixHistory.slice(0, 3).map((fx, i) => (
            <div key={i} className="text-xs text-emerald-100/90">
              <span className="font-mono font-bold mr-2">{fx.faultCode}</span>
              {fx.summary}
            </div>
          ))}
        </div>
      )}

      {report.repairs.length === 0 ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 flex items-center gap-4 text-sm text-emerald-200">
          <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
          <div>
            <div className="font-semibold text-emerald-100">
              Zero Pending Repairs
            </div>
            <p className="text-xs text-emerald-200/80 mt-0.5">
              All probed electrical, smart-light, Bluetooth, and safety monitors for {activeAppliance.name} look healthy.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {report.repairs.map((item) => {
            const sevClass =
              item.severity === "critical"
                ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                : item.severity === "high"
                ? "bg-orange-500/20 text-orange-300 border-orange-500/40"
                : "bg-amber-500/20 text-amber-300 border-amber-500/40";

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    <span className="font-mono font-bold text-slate-100 text-sm">
                      {item.code}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${sevClass}`}
                    >
                      {item.severity}
                    </span>
                    {item.autoFixAction ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                        Direct Auto-Fix Available
                      </span>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          item.diyPossible
                            ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
                            : "bg-slate-800 text-slate-300 border-slate-700"
                        }`}
                      >
                        {item.diyPossible ? "DIY Check Possible" : "Certified Technician"}
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-semibold text-sm text-amber-300">
                    {formatInrRange(item.estimatedCostInr)}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-50 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-emerald-400 shrink-0" />
                    {item.title}
                  </h2>

                  {item.autoFixAction && (
                    <button
                      type="button"
                      disabled={isFixing}
                      onClick={() =>
                        void applyDirectFix(
                          item.autoFixAction!,
                          item.code,
                          item.autoFixLabel || item.title
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      {item.autoFixLabel || "Apply Direct Fix"}
                    </button>
                  )}
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Safety First:</strong> {item.safetyWarning}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                    Recommended Diagnostic & Fix Steps
                  </div>
                  <ol className="space-y-1.5 text-xs text-slate-300 list-decimal list-inside">
                    {item.steps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmClear && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-slate-900 p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-300 font-semibold text-base">
              <AlertTriangle className="w-5 h-5" />
              Confirm Fault Queue Reset
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Only clear stored faults after completing the physical repair or verifying that the underlying electrical hazard is resolved.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAllFaults();
                  setConfirmClear(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 text-xs font-semibold"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Yes, Clear Faults
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
