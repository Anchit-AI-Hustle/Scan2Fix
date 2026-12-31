"use client";

import React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bluetooth,
  CheckCircle2,
  ScanSearch,
  ShieldAlert,
  Usb,
  Wrench,
} from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";
import { APPLIANCE_CATEGORIES } from "@/lib/diagnostics/catalog";
import { formatInrRange } from "@/lib/diagnostics/engine";
import { ScoreGauge } from "@/components/ScoreGauge";
import { ApplianceIcon } from "@/components/ApplianceIcon";

export default function CommandCenterPage() {
  const {
    activeAppliance,
    report,
    connectionError,
    selectCategory,
    connectBle,
    connectSerial,
  } = useScan2Fix();

  const kpis = [
    {
      label: activeAppliance.category === "car" ? "12V Bus Voltage" : "Mains Voltage",
      val: report.sensors.V_AC?.value,
      unit: "V",
      status: report.sensors.V_AC?.status ?? "unsupported",
    },
    {
      label: "Operating Current",
      val: report.sensors.I_RMS?.value,
      unit: "A",
      status: report.sensors.I_RMS?.status ?? "unsupported",
    },
    {
      label: "Active Power",
      val: report.sensors.P_ACT?.value,
      unit: "W",
      status: report.sensors.P_ACT?.status ?? "unsupported",
    },
    {
      label: "Power Factor",
      val: report.sensors.PF?.value,
      unit: "PF",
      status: report.sensors.PF?.status ?? "unsupported",
    },
    {
      label: "Earth Leakage",
      val: report.sensors.I_LEAK?.value,
      unit: "mA",
      status: report.sensors.I_LEAK?.status ?? "unsupported",
    },
    {
      label: "Core / Exhaust Temp",
      val: report.sensors.TEMP_INT?.value,
      unit: "°C",
      status: report.sensors.TEMP_INT?.status ?? "unsupported",
    },
  ];

  const totalCostMin = report.repairs.reduce((s, r) => s + r.estimatedCostInr[0], 0);
  const totalCostMax = report.repairs.reduce((s, r) => s + r.estimatedCostInr[1], 0);

  return (
    <div className="space-y-6">
      {/* Universal Appliance Picker Strip */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Select Any Smart Light, Bluetooth Device, Appliance or Vehicle
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Select an appliance category, connect compatible telemetry hardware, or choose an explicitly labeled simulator demo.
            </p>
          </div>
          <Link
            href="/vault"
            className="text-xs text-emerald-400 hover:text-emerald-300 font-medium inline-flex items-center gap-1"
          >
            Manage Vault <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-2">
          {APPLIANCE_CATEGORIES.map((cat) => {
            const active = activeAppliance.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => selectCategory(cat.id)}
                className={`flex flex-col items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl border text-xs font-medium transition-all ${
                  active
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-100 hover:border-slate-700"
                }`}
              >
                <ApplianceIcon category={cat.id} className="w-4 h-4" />
                <span className="truncate max-w-full">{cat.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </section>

      {connectionError && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{connectionError}</span>
        </div>
      )}

      {/* Hero Health Score + Action Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col lg:flex-row items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
          {report.overallScore === null ? (
            <div className="flex h-[156px] w-[156px] shrink-0 flex-col items-center justify-center rounded-full border-4 border-slate-800 text-center">
              <span className="text-sm font-bold text-slate-200">Not assessed</span>
              <span className="mt-1 px-4 text-[10px] text-slate-500">No measured data</span>
            </div>
          ) : (
            <ScoreGauge score={report.overallScore} grade={report.grade} />
          )}
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px] font-mono">
              <ApplianceIcon
                category={activeAppliance.category}
                className="w-3.5 h-3.5 text-emerald-400"
              />
              {activeAppliance.brand} {activeAppliance.model} • {activeAppliance.location}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
              {activeAppliance.name}
            </h1>
            <p className="text-sm text-slate-300">{report.verdict}</p>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-1 text-xs font-mono text-slate-400">
              <span>
                {activeAppliance.ratedVoltageV > 0 && activeAppliance.ratedPowerW > 0
                  ? `Rated: ${activeAppliance.ratedVoltageV}V / ${activeAppliance.ratedPowerW}W`
                  : "Ratings: not provided"}
              </span>
              <span>•</span>
              <span>Active Faults: {report.faults.length}</span>
              {report.repairs.length > 0 && (
                <>
                  <span>•</span>
                  <span className="text-amber-300">
                    Est. Fix: {formatInrRange([totalCostMin, totalCostMax])}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
          <Link
            href="/scan"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors"
          >
            <ScanSearch className="w-4 h-4" />
            Open Universal Scanner
          </Link>
          <button
            type="button"
            onClick={() => void connectBle()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700"
          >
            <Bluetooth className="w-3.5 h-3.5 text-sky-400" />
            BLE Probe
          </button>
          <button
            type="button"
            onClick={() => void connectSerial()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-medium border border-slate-800"
          >
            <Usb className="w-3.5 h-3.5 text-amber-400" />
            USB Serial
          </button>
        </div>
      </section>

      {/* 6 Live Electrical Vitals */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map((kpi) => {
          const border =
            kpi.status === "fail"
              ? "border-rose-500/40 bg-rose-950/20"
              : kpi.status === "warn"
              ? "border-amber-500/40 bg-amber-950/20"
              : "border-slate-800 bg-slate-900/60";
          const valColor =
            kpi.status === "fail"
              ? "text-rose-300"
              : kpi.status === "warn"
              ? "text-amber-300"
              : "text-slate-50";
          return (
            <div key={kpi.label} className={`rounded-xl border p-3.5 ${border}`}>
              <div className="text-[11px] text-slate-400 truncate">{kpi.label}</div>
              <div className={`mt-1 font-mono tabular-nums text-xl font-bold ${valColor}`}>
                {kpi.val !== null && kpi.val !== undefined ? kpi.val : "--"}
                <span className="text-xs font-normal text-slate-400 ml-1">
                  {kpi.unit}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Subsystems + Priority Repairs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">
              8-Subsystem Health Snapshot
            </h2>
            <Link
              href="/systems"
              className="text-xs text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1"
            >
              Checklist & Details <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {report.subsystems.map((sub) => {
              const barColor =
                sub.score === null
                  ? "bg-slate-700"
                  : sub.score >= 82
                  ? "bg-emerald-500"
                  : sub.score >= 60
                  ? "bg-amber-500"
                  : "bg-rose-500";
              return (
                <div
                  key={sub.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{sub.name}</span>
                    <span className="font-mono tabular-nums font-bold text-slate-100">
                      {sub.score === null ? "Not assessed" : `${sub.score}/100`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${barColor}`}
                      style={{ width: `${sub.score ?? 0}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 truncate">
                    {sub.summary}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-emerald-400" />
              Priority Fix Queue
            </h2>
            <Link
              href="/repairs"
              className="text-xs text-emerald-400 hover:text-emerald-300"
            >
              View All
            </Link>
          </div>

          {report.repairs.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  {report.overallScore === null ? "No verified diagnostic data" : "No active repairs identified"}
                </div>
                <p className="text-emerald-200/80 mt-0.5">
                  {report.overallScore === null
                    ? "Connect a compatible device, run a simulator demo, or enter a fault code to start an assessment."
                    : "No repair items were derived from the measurements and checks currently available."}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {report.repairs.slice(0, 3).map((rep) => (
                <div
                  key={rep.id}
                  className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-rose-200">
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                      {rep.code}
                    </span>
                    <span className="text-[11px] font-mono text-amber-300">
                      {formatInrRange(rep.estimatedCostInr)}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-100">
                    {rep.title}
                  </div>
                  <div className="text-[11px] text-slate-400 line-clamp-2">
                    {rep.safetyWarning}
                  </div>
                </div>
              ))}
            </div>
          )}

          <Link
            href="/live"
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700"
          >
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            Open Live Power Telemetry Studio
          </Link>
        </section>
      </div>
    </div>
  );
}
