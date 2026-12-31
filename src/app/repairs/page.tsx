"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";
import { formatInrRange } from "@/lib/diagnostics/engine";

export default function RepairsPage() {
  const {
    activeAppliance,
    report,
    fixHistory,
    resolveRepairItem,
    resolveAllRepairs,
    resetDeviceFixes,
    clearAllFaults,
  } = useScan2Fix();
  const [confirmClear, setConfirmClear] = useState(false);

  const totalMin = report.repairs.reduce((s, r) => s + r.estimatedCostInr[0], 0);
  const totalMax = report.repairs.reduce((s, r) => s + r.estimatedCostInr[1], 0);
  const hasAssessment = report.overallScore !== null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
            Fix &amp; Repair Optimizer - {activeAppliance.name}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Apply &amp; verify fixes for every reported issue. Resolved faults, verified telemetry, and health score updates are saved automatically and persist across page refreshes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {report.repairs.length > 0 && (
            <button
              type="button"
              onClick={() => resolveAllRepairs()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fix &amp; Verify All ({report.repairs.length})
            </button>
          )}
          <Link
            href="/agent"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 border border-violet-500/35 text-xs font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            Ask Agent
          </Link>
          {report.repairs.length > 0 && (
            <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-mono text-amber-300">
              Est. Total: {formatInrRange([totalMin, totalMax])}
            </div>
          )}
          {fixHistory.length > 0 && (
            <button
              type="button"
              onClick={() => resetDeviceFixes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Fixes
            </button>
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
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-emerald-200">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Verified Applied Fixes ({fixHistory.length}) — Saved on this device
            </span>
            {report.overallScore !== null && (
              <span className="font-mono text-emerald-300">
                Current Score: {report.overallScore}/100 ({report.grade})
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            {fixHistory.slice(0, 5).map((fx) => (
              <div
                key={fx.id}
                className="rounded-xl bg-slate-950/60 border border-emerald-500/25 px-3 py-2 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-100">
                  <div>
                    <span className="font-mono font-bold text-emerald-300 mr-2">
                      {fx.faultCode}
                    </span>
                    {fx.summary}
                  </div>
                  {fx.scoreBefore !== null && fx.scoreAfter !== null && (
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                      Score {fx.scoreBefore} → {fx.scoreAfter}
                    </span>
                  )}
                </div>
                {fx.verifiedMetrics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {fx.verifiedMetrics.map((m, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 font-mono text-[10px] text-emerald-300/90"
                      >
                        ✓ {m}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {report.repairs.length === 0 ? (
        <div
          className={`rounded-2xl border p-6 flex items-center gap-4 text-sm ${
            hasAssessment
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {hasAssessment ? (
            <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-8 h-8 text-amber-400 shrink-0" />
          )}
          <div>
            <div className="font-semibold">
              {hasAssessment
                ? `Zero pending repairs — Health Score ${report.overallScore}/100 (${report.grade})`
                : "Assessment needed"}
            </div>
            <p className="text-xs mt-0.5 opacity-90">
              {!hasAssessment
                ? `No verified measurements are available for ${activeAppliance.name}. Connect a device, load a scenario, or record a physical inspection.`
                : `All probed telemetry, acoustic, and inspection checks for ${activeAppliance.name} are verified healthy and saved.`}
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

                  <button
                    type="button"
                    onClick={() => resolveRepairItem(item)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shrink-0 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {item.checklistItemId
                      ? "Mark Inspection Fixed"
                      : "Mark Fixed & Verify"}
                  </button>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Safety First:</strong> {item.safetyWarning}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                    Recommended Diagnostic &amp; Fix Steps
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
                Yes, Resolve &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
