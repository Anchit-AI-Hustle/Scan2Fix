"use client";

import React, { useEffect, useState } from "react";
import {
  Bluetooth,
  CheckCircle2,
  Cpu,
  Terminal,
  Usb,
  XCircle,
} from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";

export default function SetupPage() {
  const {
    transportType,
    protocol,
    deviceName,
    rawLog,
    connectBle,
    connectSerial,
    useSimulator,
    appendRawCommand,
  } = useScan2Fix();

  const [cmdInput, setCmdInput] = useState("");
  const [caps, setCaps] = useState({
    ble: false,
    serial: false,
    mic: false,
    idb: false,
  });

  useEffect(() => {
    setCaps({
      ble: typeof navigator !== "undefined" && "bluetooth" in navigator,
      serial: typeof navigator !== "undefined" && "serial" in navigator,
      mic:
        typeof navigator !== "undefined" &&
        Boolean(navigator.mediaDevices?.getUserMedia),
      idb: typeof window !== "undefined" && "indexedDB" in window,
    });
  }, []);

  const handleSendCmd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdInput.trim()) return;
    appendRawCommand(cmdInput);
    setCmdInput("");
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
          Hardware Probes, Browser Capabilities & Raw Terminal
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Connect BLE Smart Power Meters, USB Serial ESP32/PZEM-004T bridges, or ELM327 OBD-II adapters directly from your browser over HTTPS.
        </p>
      </div>

      {/* Browser Capability Matrix */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Web Bluetooth (BLE 4.0+)", ok: caps.ble },
          { label: "Web Serial (USB Bridges)", ok: caps.serial },
          { label: "Web Audio Mic (Hum Check)", ok: caps.mic },
          { label: "IndexedDB Local Vault", ok: caps.idb },
        ].map((cap) => (
          <div
            key={cap.label}
            className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between gap-2"
          >
            <span className="text-xs font-medium text-slate-200">{cap.label}</span>
            {cap.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
          </div>
        ))}
      </section>

      {/* Transport Connection Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Bluetooth className="w-4 h-4 text-sky-400" />
            BLE Power Meter / OBD-II
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pairs with BLE GATT UART probes (`FFF0`, `FFE0`, `18F0`, Nordic UART `6E400001`) including smart watt-meters, ESP32 bridges, and Vgate/Veepeak OBD-II adapters.
          </p>
          <button
            type="button"
            onClick={() => void connectBle()}
            className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
          >
            Pair BLE Probe
          </button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Usb className="w-4 h-4 text-amber-400" />
            USB Web Serial Bridge
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Connect wired USB PZEM-004T, INA219, Tasmota/Shelly serial monitors, or USB ELM327 adapters at 115200 baud.
          </p>
          <button
            type="button"
            onClick={() => void connectSerial()}
            className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs border border-slate-700"
          >
            Open USB Serial Port
          </button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Cpu className="w-4 h-4 text-emerald-400" />
            Physics-Coupled Simulator
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Active now: <strong className="text-slate-200">{deviceName}</strong> ({transportType}). Great for testing all 8 appliance/car fault scenarios without hardware.
          </p>
          <button
            type="button"
            onClick={useSimulator}
            className="w-full py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-emerald-300 font-semibold text-xs border border-emerald-500/30"
          >
            Use Live Simulator
          </button>
        </div>
      </section>

      {/* Raw Diagnostic Command Terminal */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            Raw Probe / AT Command Console
          </h2>
          <span className="text-[11px] font-mono text-slate-500">{protocol}</span>
        </div>

        <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 font-mono text-xs text-emerald-300/90 h-52 overflow-y-auto space-y-1">
          {rawLog.map((line, i) => (
            <div key={i} className="break-all">
              {line}
            </div>
          ))}
        </div>

        <form onSubmit={handleSendCmd} className="flex gap-2">
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder="Try: ATI, READ ALL, ATRV, FAULTS"
            className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
          >
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
