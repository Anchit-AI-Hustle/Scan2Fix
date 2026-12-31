"use client";

import React, { useState } from "react";
import { Archive, Plus, Printer, Trash2 } from "lucide-react";
import { useScan2Fix } from "@/context/Scan2FixContext";
import { APPLIANCE_CATEGORIES } from "@/lib/diagnostics/catalog";
import { ApplianceCategory } from "@/lib/diagnostics/types";
import { ApplianceIcon } from "@/components/ApplianceIcon";

export default function ApplianceVaultPage() {
  const {
    appliances,
    activeAppliance,
    snapshots,
    selectAppliance,
    addAppliance,
    removeAppliance,
    removeSnapshot,
  } = useScan2Fix();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<ApplianceCategory>("ac");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [location, setLocation] = useState("Home");
  const [ratedPowerW, setRatedPowerW] = useState("1500");

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const catMeta =
      APPLIANCE_CATEGORIES.find((c) => c.id === category) ??
      APPLIANCE_CATEGORIES[0];
    const powerNum = Number(ratedPowerW) || catMeta.defaultPowerW;
    await addAppliance({
      name: name.trim(),
      category,
      brand: brand.trim() || "Generic",
      model: model.trim() || "Standard",
      serialOrVin: `S2F-${Date.now().toString().slice(-6)}`,
      ratedVoltageV: catMeta.defaultVoltageV,
      ratedPowerW: powerNum,
      ratedCurrentA: Number((powerNum / catMeta.defaultVoltageV).toFixed(1)),
      ageYears: 1,
      location: location.trim() || "Home",
      notes: "",
    });
    setName("");
    setBrand("");
    setModel("");
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-50">
            Appliance Vault & Historical Health Log
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Register any electrical appliance or vehicle locally in IndexedDB, track scan history over time, and print health certificates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium border border-slate-700"
        >
          <Printer className="w-3.5 h-3.5" />
          Print Vault Summary
        </button>
      </div>

      {/* Add Appliance Form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="no-print rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Plus className="w-4 h-4 text-emerald-400" />
          Add New Electrical Appliance or Vehicle
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (e.g. Guest Room AC)"
            className="lg:col-span-2 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ApplianceCategory)}
            className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
          >
            {APPLIANCE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            placeholder="Brand (e.g. LG)"
            className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <input
            type="number"
            value={ratedPowerW}
            onChange={(e) => setRatedPowerW(e.target.value)}
            placeholder="Rated Watts"
            className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs px-4 py-2"
          >
            Save to Vault
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="Model Number (optional)"
            className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Room / Location (e.g. Kitchen, Garage)"
            className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
          />
        </div>
      </form>

      {/* Saved Appliances Grid */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Archive className="w-4 h-4 text-emerald-400" />
          Registered Appliances ({appliances.length})
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {appliances.map((app) => {
            const selected = app.id === activeAppliance.id;
            return (
              <div
                key={app.id}
                className={`rounded-2xl border p-4 space-y-2 transition-colors ${
                  selected
                    ? "border-emerald-500/45 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-900/60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-emerald-400">
                      <ApplianceIcon category={app.category} className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-100">
                        {app.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {app.brand} {app.model} • {app.location}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeAppliance(app.id)}
                    title="Delete appliance"
                    className="no-print text-slate-500 hover:text-rose-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 text-[11px] font-mono text-slate-400">
                  <span>
                    {app.ratedVoltageV}V • {app.ratedPowerW}W
                  </span>
                  <button
                    type="button"
                    onClick={() => selectAppliance(app.id)}
                    className={`no-print px-2.5 py-1 rounded-lg font-sans font-semibold text-xs ${
                      selected
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                    }`}
                  >
                    {selected ? "Active Target" : "Select to Scan"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Saved Scan Snapshots */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-100">
          Saved Diagnostic Snapshots ({snapshots.length})
        </h2>

        {snapshots.length === 0 ? (
          <p className="text-xs text-slate-400">
            No snapshots saved yet. Go to the Universal Scanner and click &ldquo;Save Snapshot&rdquo; to record baseline health over time.
          </p>
        ) : (
          <div className="space-y-2.5">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-3">
                  <ApplianceIcon
                    category={snap.applianceCategory}
                    className="w-4 h-4 text-emerald-400"
                  />
                  <div>
                    <div className="font-semibold text-slate-100">{snap.label}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {new Date(snap.savedAt).toLocaleString("en-IN")} • {snap.faultCount} fault(s)
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-emerald-300">
                    {snap.overallScore === null ? "Not assessed" : `${snap.overallScore}/100 (${snap.grade})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeSnapshot(snap.id)}
                    className="no-print text-slate-500 hover:text-rose-400 p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
