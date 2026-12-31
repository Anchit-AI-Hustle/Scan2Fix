"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, RotateCcw } from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";

export default function SubsystemsPage() {
  const { activeAppliance, report, setChecklistStatus } = useScan2Fix();

  const verifiedOkCount = report.checklist.filter((c) => c.status === "ok").length;
  const issueCount = report.checklist.filter((c) => c.status === "issue").length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
          8-Subsystem Health Rubric & Guided Safety Checklist
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Evaluates {activeAppliance.name} across electrical, thermal, drive, control, earthing, acoustic, and physical inspection criteria. Verified OK items never reduce your score.
        </p>
      </div>

      {/* 8 Subsystems Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {report.subsystems.map((sub) => {
          const badge =
            sub.status === "optimal"
              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              : sub.status === "attention"
              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
              : sub.status === "unassessed"
              ? "bg-slate-800 text-slate-400 border-slate-700"
              : "bg-rose-500/15 text-rose-300 border-rose-500/30";
          const bar =
            sub.status === "optimal"
              ? "bg-emerald-500"
              : sub.status === "attention"
              ? "bg-amber-500"
              : sub.status === "unassessed"
              ? "bg-slate-700"
              : "bg-rose-500";

          return (
            <div
              key={sub.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">{sub.name}</h2>
                <div className="flex items-center gap-2">
                  <span className="font-mono tabular-nums text-sm font-bold text-slate-50">
                    {sub.score === null ? "Not assessed" : `${sub.score}/100`}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${badge}`}
                  >
                    {sub.status}
                  </span>
                </div>
              </div>

              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div className={`h-full ${bar}`} style={{ width: `${sub.score ?? 0}%` }} />
              </div>

              {sub.status === "unassessed" ? (
                <p className="text-xs text-slate-400">{sub.summary}</p>
              ) : sub.deductions.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Available measurements and completed checks are within configured ranges.
                </p>
              ) : (
                <ul className="space-y-1 text-xs text-amber-200/90 list-disc list-inside">
                  {sub.deductions.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {/* 60-Second Physical & Electrical Safety Checklist */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-400" />
              60-Second Physical & Safety Inspection ({activeAppliance.category.toUpperCase()})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mark each check after inspecting your appliance. Flagged issues automatically enter your Repair Queue.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="text-emerald-300">{verifiedOkCount} OK</span>
            <span className="text-rose-300">{issueCount} Issues</span>
          </div>
        </div>

        <div className="space-y-2.5">
          {report.checklist.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                item.status === "ok"
                  ? "border-emerald-500/35 bg-emerald-500/10"
                  : item.status === "issue"
                  ? "border-rose-500/35 bg-rose-950/25"
                  : "border-slate-800 bg-slate-950/60"
              }`}
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-100">
                  {item.label}
                </div>
                <div className="text-[11px] text-slate-400">{item.hint}</div>
                {item.safetyNote && (
                  <div className="text-[11px] text-amber-300/90">
                    Note: {item.safetyNote}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setChecklistStatus(item.id, "ok")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                    item.status === "ok"
                      ? "bg-emerald-500 text-slate-950 border-emerald-400"
                      : "bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500/50"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Verified OK
                </button>
                <button
                  type="button"
                  onClick={() => setChecklistStatus(item.id, "issue")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border ${
                    item.status === "issue"
                      ? "bg-rose-500 text-slate-950 border-rose-400"
                      : "bg-slate-900 text-slate-300 border-slate-700 hover:border-rose-500/50"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Flag Issue
                </button>
                {item.status !== "unchecked" && (
                  <button
                    type="button"
                    onClick={() => setChecklistStatus(item.id, "unchecked")}
                    title="Reset"
                    className="p-1.5 rounded-lg bg-slate-900 text-slate-400 hover:text-slate-100 border border-slate-800"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
