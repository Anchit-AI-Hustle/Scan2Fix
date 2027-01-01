"use client";

import React from "react";
import { Download, Pause, Play, Trash2 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useScan2Fix } from "@/context/Scan2FixContext";

export default function LiveTelemetryPage() {
  const {
    connectionStatus,
    activeAppliance,
    report,
    liveSeries,
    isStreaming,
    toggleStreaming,
    clearLiveSeries,
    useSimulator: activateSimulator,
  } = useScan2Fix();

  const handleExportCsv = () => {
    const header = "time,voltage_V,current_A,power_W,power_factor,temp_C\n";
    const rows = liveSeries
      .map(
        (pt) =>
          `${pt.time},${pt.voltage},${pt.current},${pt.power},${pt.powerFactor},${pt.temp}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scan2fix-telemetry-${activeAppliance.category}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
            Live Electrical Telemetry Studio
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Real-time Power (W), Voltage (V), Current (A), and Thermal (°C) waveform monitor for {activeAppliance.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {connectionStatus !== "connected" ? (
            <button
              type="button"
              onClick={() => {
                activateSimulator();
                if (!isStreaming) toggleStreaming();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
            >
              <Play className="w-3.5 h-3.5" />
              Start Simulator Stream
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleStreaming}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
            >
              {isStreaming ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause Stream
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Resume Stream
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={liveSeries.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium border border-slate-700"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV ({liveSeries.length})
          </button>

          <button
            type="button"
            onClick={clearLiveSeries}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 text-xs font-medium border border-slate-800"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {connectionStatus !== "connected" && liveSeries.length === 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span>
            No live hardware probe or simulator is streaming yet. Connect a USB Serial/BLE probe on Setup or start the demo simulator stream to view live waveforms.
          </span>
        </div>
      )}

      {/* Live Numeric Readouts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Active Power", val: report.sensors.P_ACT?.value, unit: "W", color: "text-emerald-300" },
          { label: "Supply Voltage", val: report.sensors.V_AC?.value, unit: "V", color: "text-sky-300" },
          { label: "Load Current", val: report.sensors.I_RMS?.value, unit: "A", color: "text-amber-300" },
          { label: "Core Temp", val: report.sensors.TEMP_INT?.value, unit: "°C", color: "text-rose-300" },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"
          >
            <div className="text-[11px] text-slate-400">{item.label}</div>
            <div className={`mt-1 font-mono tabular-nums text-2xl font-bold ${item.color}`}>
              {item.val !== null && item.val !== undefined ? item.val : "--"}
              <span className="text-xs font-normal text-slate-500 ml-1">
                {item.unit}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Active Power Consumption (W)
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={liveSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                <YAxis stroke="#64748b" fontSize={10} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="power"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">
            Supply Voltage (V) & Core Temperature (°C)
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={liveSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                <YAxis stroke="#64748b" fontSize={10} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    fontSize: "12px",
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="voltage"
                  name="Voltage (V)"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="temp"
                  name="Temp (°C)"
                  stroke="#f43f5e"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
