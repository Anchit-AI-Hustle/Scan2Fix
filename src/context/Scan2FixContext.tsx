"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  APPLIANCE_CATEGORIES,
  getDefaultChecklist,
  SIMULATOR_PRESETS,
} from "@/lib/diagnostics/catalog";
import {
  computeDiagnosticReport,
  lookupFaultCode,
} from "@/lib/diagnostics/engine";
import {
  AcousticSample,
  ApplianceCategory,
  ApplianceProfile,
  ChecklistItem,
  ChecklistStatus,
  ConnectionStatus,
  DiagnosticReport,
  FaultCode,
  LiveDataPoint,
  ScanSnapshot,
  ScanStage,
  SensorReading,
  TransportType,
} from "@/lib/diagnostics/types";
import {
  connectBleHardware,
  connectSerialHardware,
  generateSimulatedFrame,
  getPresetById,
  runAcousticMicCheck,
} from "@/lib/hardware/transport";
import {
  deleteAppliance,
  deleteSnapshot,
  loadAppliances,
  loadSnapshots,
  saveAppliance,
  saveSnapshot,
} from "@/lib/storage/db";

const INITIAL_STAGES: ScanStage[] = [
  {
    id: 1,
    label: "Transport & Supply Handshake",
    detail: "Verify BLE / Serial bridge or live simulator bus",
    status: "idle",
  },
  {
    id: 2,
    label: "Power Signature Sweep",
    detail: "Probe V_AC, I_RMS, P_ACT, Power Factor & Frequency",
    status: "idle",
  },
  {
    id: 3,
    label: "Earth Leakage & Safety Envelope",
    detail: "Check ground leakage (mA), inrush peak & thermal margin",
    status: "idle",
  },
  {
    id: 4,
    label: "Fault Code / Blink / OBD Sweep",
    detail: "Decode active error codes, LED blinks & telemetry anomalies",
    status: "idle",
  },
  {
    id: 5,
    label: "Acoustic & Vibration Profile",
    detail: "Analyze hum, bearing whine & compressor/motor resonance",
    status: "idle",
  },
  {
    id: 6,
    label: "8-Subsystem Rubric & INR Plan",
    detail: "Compute 0-100 health score and prioritized repair queue",
    status: "idle",
  },
];

interface Scan2FixContextValue {
  connectionStatus: ConnectionStatus;
  transportType: TransportType;
  protocol: string;
  deviceName: string;
  connectionError: string | null;
  activePresetId: string;
  activeAppliance: ApplianceProfile;
  appliances: ApplianceProfile[];
  snapshots: ScanSnapshot[];
  report: DiagnosticReport;
  isScanning: boolean;
  scanStages: ScanStage[];
  isMicChecking: boolean;
  micError: string | null;
  liveSeries: LiveDataPoint[];
  isStreaming: boolean;
  rawLog: string[];
  selectPreset: (presetId: string) => void;
  selectCategory: (category: ApplianceCategory) => void;
  selectAppliance: (applianceId: string) => void;
  addAppliance: (
    data: Omit<ApplianceProfile, "id" | "createdAt">
  ) => Promise<ApplianceProfile>;
  removeAppliance: (id: string) => Promise<void>;
  connectBle: () => Promise<void>;
  connectSerial: () => Promise<void>;
  useSimulator: () => void;
  runFullScan: () => Promise<void>;
  addManualFault: (rawCode: string) => void;
  removeFault: (code: string) => void;
  clearAllFaults: () => void;
  setChecklistStatus: (itemId: string, status: ChecklistStatus) => void;
  runMicCheck: () => Promise<void>;
  toggleStreaming: () => void;
  clearLiveSeries: () => void;
  saveCurrentSnapshot: (customLabel?: string) => Promise<ScanSnapshot>;
  removeSnapshot: (id: string) => Promise<void>;
  appendRawCommand: (cmd: string) => string;
}

const Scan2FixContext = createContext<Scan2FixContextValue | null>(null);

function makeDefaultApplianceFromPreset(presetId: string): ApplianceProfile {
  const preset = getPresetById(presetId);
  return {
    id: `app-${preset.id}`,
    ...preset.defaultAppliance,
    createdAt: new Date().toISOString(),
  };
}

export function Scan2FixProvider({ children }: { children: React.ReactNode }) {
  const initialPreset = SIMULATOR_PRESETS[0];

  const [transportType, setTransportType] =
    useState<TransportType>("simulator");
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("connected");
  const [protocol, setProtocol] = useState<string>(
    "Universal Physics Simulator (BLE / Serial / OBD-II)"
  );
  const [deviceName, setDeviceName] = useState<string>(
    "Scan2Fix Virtual Probe"
  );
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [activePresetId, setActivePresetId] = useState<string>(
    initialPreset.id
  );
  const [appliances, setAppliances] = useState<ApplianceProfile[]>(() =>
    SIMULATOR_PRESETS.slice(0, 4).map((p) => makeDefaultApplianceFromPreset(p.id))
  );
  const [activeAppliance, setActiveAppliance] = useState<ApplianceProfile>(() =>
    makeDefaultApplianceFromPreset(initialPreset.id)
  );
  const [snapshots, setSnapshots] = useState<ScanSnapshot[]>([]);

  const [sensors, setSensors] = useState<Record<string, SensorReading>>(
    () => generateSimulatedFrame(initialPreset, initialPreset.category, 1).sensors
  );
  const [activeFaults, setActiveFaults] = useState<FaultCode[]>(() =>
    initialPreset.faultCodes.map((c) => lookupFaultCode(c, initialPreset.category))
  );
  const [checklist, setChecklist] = useState<ChecklistItem[]>(() =>
    getDefaultChecklist(initialPreset.category)
  );
  const [acoustic, setAcoustic] = useState<AcousticSample | null>({
    timestamp: Date.now(),
    peakHz: initialPreset.acousticPeakHz,
    rmsDb: initialPreset.acousticRmsDb,
    anomalyScore: 12,
    verdict: initialPreset.acousticVerdict,
    notes: "Baseline simulated acoustic signature.",
  });

  const [isScanning, setIsScanning] = useState(false);
  const [scanStages, setScanStages] = useState<ScanStage[]>(INITIAL_STAGES);
  const [isMicChecking, setIsMicChecking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const [liveSeries, setLiveSeries] = useState<LiveDataPoint[]>([]);
  const [isStreaming, setIsStreaming] = useState(true);
  const [rawLog, setRawLog] = useState<string[]>([
    "Scan2Fix Universal Diagnostic Bus initialized.",
    "Ready for BLE Smart Power Meter, USB Serial Bridge, OBD-II, or Simulator.",
  ]);

  const tickRef = useRef(1);

  // Hydrate persisted appliances & snapshots from IndexedDB
  useEffect(() => {
    void (async () => {
      const [storedApps, storedSnaps] = await Promise.all([
        loadAppliances(),
        loadSnapshots(),
      ]);
      if (storedApps.length > 0) {
        setAppliances(storedApps);
      }
      if (storedSnaps.length > 0) {
        setSnapshots(storedSnaps);
      }
    })();
  }, []);

  // Live telemetry ticker (updates charts & sensor values every 1.5s when streaming)
  useEffect(() => {
    if (!isStreaming || connectionStatus !== "connected") return;
    const preset = getPresetById(activePresetId);

    const timer = setInterval(() => {
      tickRef.current += 1;
      const frame = generateSimulatedFrame(
        preset,
        activeAppliance.category,
        tickRef.current
      );
      setSensors(frame.sensors);

      const now = new Date();
      const timeLabel = now.toTimeString().slice(0, 8);
      const pt: LiveDataPoint = {
        time: timeLabel,
        timestamp: now.getTime(),
        voltage: frame.sensors.V_AC?.value ?? 0,
        current: frame.sensors.I_RMS?.value ?? 0,
        power: frame.sensors.P_ACT?.value ?? 0,
        powerFactor: frame.sensors.PF?.value ?? 0,
        temp: frame.sensors.TEMP_INT?.value ?? 0,
      };
      setLiveSeries((prev) => [...prev.slice(-39), pt]);
    }, 1500);

    return () => clearInterval(timer);
  }, [isStreaming, connectionStatus, activePresetId, activeAppliance.category]);

  const report = useMemo<DiagnosticReport>(() => {
    return computeDiagnosticReport({
      applianceId: activeAppliance.id,
      applianceName: activeAppliance.name,
      applianceCategory: activeAppliance.category,
      transportUsed: transportType,
      protocol,
      sensors,
      activeFaults,
      checklist,
      acoustic,
    });
  }, [
    activeAppliance,
    transportType,
    protocol,
    sensors,
    activeFaults,
    checklist,
    acoustic,
  ]);

  const selectPreset = useCallback((presetId: string) => {
    const preset = getPresetById(presetId);
    setActivePresetId(preset.id);
    const app = makeDefaultApplianceFromPreset(preset.id);
    setActiveAppliance(app);
    const frame = generateSimulatedFrame(preset, preset.category, 1);
    setSensors(frame.sensors);
    setActiveFaults(
      preset.faultCodes.map((c) => lookupFaultCode(c, preset.category))
    );
    setChecklist(getDefaultChecklist(preset.category));
    setAcoustic({
      timestamp: Date.now(),
      peakHz: preset.acousticPeakHz,
      rmsDb: preset.acousticRmsDb,
      anomalyScore: preset.acousticVerdict === "normal" ? 12 : 64,
      verdict: preset.acousticVerdict,
      notes:
        preset.acousticVerdict === "normal"
          ? "Smooth acoustic baseline within normal dB floor."
          : `Detected ${preset.acousticVerdict} signature around ${preset.acousticPeakHz} Hz (${preset.acousticRmsDb} dB).`,
    });
    setLiveSeries([]);
    setScanStages(INITIAL_STAGES);
    setRawLog((prev) => [
      ...prev.slice(-24),
      `Loaded profile: ${preset.label} (${preset.category.toUpperCase()})`,
    ]);
  }, []);

  const selectCategory = useCallback(
    (category: ApplianceCategory) => {
      const matchingPreset = SIMULATOR_PRESETS.find(
        (p) => p.category === category
      );
      if (matchingPreset) {
        selectPreset(matchingPreset.id);
        return;
      }
      const meta =
        APPLIANCE_CATEGORIES.find((c) => c.id === category) ??
        APPLIANCE_CATEGORIES[APPLIANCE_CATEGORIES.length - 1];
      setActiveAppliance({
        id: `app-${category}-${Date.now()}`,
        name: `My ${meta.label}`,
        category,
        brand: "Universal",
        model: "Standard",
        serialOrVin: "NOT-SET",
        ratedVoltageV: meta.defaultVoltageV,
        ratedPowerW: meta.defaultPowerW,
        ratedCurrentA: meta.defaultCurrentA,
        ageYears: 2,
        location: "Home",
        notes: "",
        createdAt: new Date().toISOString(),
      });
      setChecklist(getDefaultChecklist(category));
      setActiveFaults([]);
      setScanStages(INITIAL_STAGES);
    },
    [selectPreset]
  );

  const selectAppliance = useCallback(
    (applianceId: string) => {
      const found = appliances.find((a) => a.id === applianceId);
      if (!found) return;
      setActiveAppliance(found);
      setChecklist(getDefaultChecklist(found.category));
      const matchingPreset = SIMULATOR_PRESETS.find(
        (p) => p.category === found.category
      );
      if (matchingPreset) {
        setActivePresetId(matchingPreset.id);
        const frame = generateSimulatedFrame(matchingPreset, found.category, 1);
        setSensors(frame.sensors);
      }
    },
    [appliances]
  );

  const addAppliance = useCallback(
    async (data: Omit<ApplianceProfile, "id" | "createdAt">) => {
      const created: ApplianceProfile = {
        ...data,
        id: `app-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setAppliances((prev) => [created, ...prev]);
      setActiveAppliance(created);
      setChecklist(getDefaultChecklist(created.category));
      await saveAppliance(created);
      return created;
    },
    []
  );

  const removeAppliance = useCallback(async (id: string) => {
    setAppliances((prev) => prev.filter((a) => a.id !== id));
    await deleteAppliance(id);
  }, []);

  const connectBle = useCallback(async () => {
    setConnectionStatus("connecting");
    setConnectionError(null);
    const res = await connectBleHardware();
    if (res.ok) {
      setTransportType("ble");
      setConnectionStatus("connected");
      setDeviceName(res.deviceName || "BLE Probe");
      setProtocol(res.protocol || "BLE GATT UART");
      setRawLog((prev) => [
        ...prev.slice(-24),
        `BLE Connected: ${res.deviceName} via ${res.protocol}`,
      ]);
    } else {
      setConnectionStatus("connected");
      setTransportType("simulator");
      setConnectionError(res.error || "BLE pairing failed.");
      setRawLog((prev) => [...prev.slice(-24), `BLE Error: ${res.error}`]);
    }
  }, []);

  const connectSerial = useCallback(async () => {
    setConnectionStatus("connecting");
    setConnectionError(null);
    const res = await connectSerialHardware();
    if (res.ok) {
      setTransportType("serial");
      setConnectionStatus("connected");
      setDeviceName(res.deviceName || "USB Serial Probe");
      setProtocol(res.protocol || "Web Serial 115200");
      setRawLog((prev) => [
        ...prev.slice(-24),
        `USB Serial Connected: ${res.protocol}`,
      ]);
    } else {
      setConnectionStatus("connected");
      setTransportType("simulator");
      setConnectionError(res.error || "USB Serial connection failed.");
      setRawLog((prev) => [...prev.slice(-24), `Serial Error: ${res.error}`]);
    }
  }, []);

  const useSimulator = useCallback(() => {
    setTransportType("simulator");
    setConnectionStatus("connected");
    setConnectionError(null);
    setDeviceName("Scan2Fix Virtual Probe");
    setProtocol("Universal Physics Simulator (BLE / Serial / OBD-II)");
  }, []);

  const runFullScan = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    setScanStages(INITIAL_STAGES.map((s) => ({ ...s, status: "idle" })));

    const preset = getPresetById(activePresetId);
    const details = [
      `Bus locked: ${protocol} (${activeAppliance.name})`,
      `Probed 14 electrical & thermal metrics (V=${sensors.V_AC?.value ?? "--"}V, P=${sensors.P_ACT?.value ?? "--"}W)`,
      `Earth leakage: ${sensors.I_LEAK?.value ?? "--"} mA | Inrush: ${sensors.I_INRUSH?.value ?? "--"} A`,
      `Evaluated ${activeFaults.length} active fault code(s) & telemetry rules`,
      acoustic
        ? `Acoustic floor: ${acoustic.rmsDb} dB @ ${acoustic.peakHz} Hz (${acoustic.verdict})`
        : "Acoustic baseline evaluated",
      "Scored 8 subsystems and prioritized INR repair queue",
    ];

    for (let i = 0; i < INITIAL_STAGES.length; i++) {
      setScanStages((prev) =>
        prev.map((s, idx) =>
          idx === i ? { ...s, status: "active" } : s
        )
      );
      await new Promise((r) => setTimeout(r, 340));

      if (i === 1) {
        const frame = generateSimulatedFrame(
          preset,
          activeAppliance.category,
          tickRef.current + 1
        );
        setSensors(frame.sensors);
      }

      setScanStages((prev) =>
        prev.map((s, idx) =>
          idx === i ? { ...s, status: "done", detail: details[i] } : s
        )
      );
    }

    setRawLog((prev) => [
      ...prev.slice(-24),
      `Deep Scan complete for ${activeAppliance.name} — Score ${report.overallScore}/100`,
    ]);
    setIsScanning(false);
  }, [
    isScanning,
    activePresetId,
    protocol,
    activeAppliance,
    sensors,
    activeFaults.length,
    acoustic,
    report.overallScore,
  ]);

  const addManualFault = useCallback(
    (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;
      const decoded = lookupFaultCode(trimmed, activeAppliance.category);
      setActiveFaults((prev) => {
        if (prev.some((f) => f.code.toUpperCase() === decoded.code.toUpperCase())) {
          return prev;
        }
        return [decoded, ...prev];
      });
      setRawLog((prev) => [
        ...prev.slice(-24),
        `Decoded manual/blink fault: ${decoded.code} (${decoded.title})`,
      ]);
    },
    [activeAppliance.category]
  );

  const removeFault = useCallback((code: string) => {
    setActiveFaults((prev) =>
      prev.filter((f) => f.code.toUpperCase() !== code.toUpperCase())
    );
  }, []);

  const clearAllFaults = useCallback(() => {
    setActiveFaults([]);
    setRawLog((prev) => [
      ...prev.slice(-24),
      "Cleared active fault queue after verification.",
    ]);
  }, []);

  const setChecklistStatus = useCallback(
    (itemId: string, status: ChecklistStatus) => {
      setChecklist((prev) =>
        prev.map((item) =>
          item.id === itemId ? { ...item, status } : item
        )
      );
    },
    []
  );

  const runMicCheck = useCallback(async () => {
    setIsMicChecking(true);
    setMicError(null);
    const res = await runAcousticMicCheck();
    if (res.ok && res.sample) {
      setAcoustic(res.sample);
      setRawLog((prev) => [
        ...prev.slice(-24),
        `Mic Acoustic Check: ${res.sample?.peakHz} Hz, ${res.sample?.rmsDb} dB (${res.sample?.verdict})`,
      ]);
    } else {
      setMicError(res.error || "Could not capture microphone audio.");
    }
    setIsMicChecking(false);
  }, []);

  const toggleStreaming = useCallback(() => {
    setIsStreaming((prev) => !prev);
  }, []);

  const clearLiveSeries = useCallback(() => {
    setLiveSeries([]);
  }, []);

  const saveCurrentSnapshot = useCallback(
    async (customLabel?: string) => {
      const snap: ScanSnapshot = {
        id: `snap-${Date.now()}`,
        label:
          customLabel?.trim() ||
          `${activeAppliance.name} (${new Date().toLocaleDateString("en-IN")})`,
        savedAt: new Date().toISOString(),
        applianceId: activeAppliance.id,
        applianceName: activeAppliance.name,
        applianceCategory: activeAppliance.category,
        overallScore: report.overallScore,
        grade: report.grade,
        faultCount: report.faults.length,
        report,
      };
      setSnapshots((prev) => [snap, ...prev]);
      await saveSnapshot(snap);
      return snap;
    },
    [activeAppliance, report]
  );

  const removeSnapshot = useCallback(async (id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
    await deleteSnapshot(id);
  }, []);

  const appendRawCommand = useCallback(
    (cmd: string) => {
      const clean = cmd.trim().toUpperCase();
      let response = "OK";
      if (clean === "ATI" || clean === "INFO") {
        response = `Scan2Fix Universal Probe v2.0 [${protocol}]`;
      } else if (clean === "READ ALL" || clean === "0100") {
        response = `V=${sensors.V_AC?.value ?? "--"}V I=${sensors.I_RMS?.value ?? "--"}A P=${sensors.P_ACT?.value ?? "--"}W PF=${sensors.PF?.value ?? "--"} LEAK=${sensors.I_LEAK?.value ?? "--"}mA`;
      } else if (clean === "ATRV" || clean === "VOLT") {
        response = `${sensors.V_AC?.value ?? "--"}V (Aux: ${sensors.V_BATT?.value ?? "--"}V)`;
      } else if (clean === "03" || clean === "FAULTS") {
        response =
          activeFaults.length === 0
            ? "NO FAULTS STORED"
            : activeFaults.map((f) => f.code).join(", ");
      } else {
        response = `ACK ${clean} -> ${activeAppliance.category.toUpperCase()} BUS READY`;
      }

      setRawLog((prev) => [...prev.slice(-30), `> ${clean}`, `< ${response}`]);
      return response;
    },
    [protocol, sensors, activeFaults, activeAppliance.category]
  );

  return (
    <Scan2FixContext.Provider
      value={{
        connectionStatus,
        transportType,
        protocol,
        deviceName,
        connectionError,
        activePresetId,
        activeAppliance,
        appliances,
        snapshots,
        report,
        isScanning,
        scanStages,
        isMicChecking,
        micError,
        liveSeries,
        isStreaming,
        rawLog,
        selectPreset,
        selectCategory,
        selectAppliance,
        addAppliance,
        removeAppliance,
        connectBle,
        connectSerial,
        useSimulator,
        runFullScan,
        addManualFault,
        removeFault,
        clearAllFaults,
        setChecklistStatus,
        runMicCheck,
        toggleStreaming,
        clearLiveSeries,
        saveCurrentSnapshot,
        removeSnapshot,
        appendRawCommand,
      }}
    >
      {children}
    </Scan2FixContext.Provider>
  );
}

export function useScan2Fix() {
  const ctx = useContext(Scan2FixContext);
  if (!ctx) {
    throw new Error("useScan2Fix must be used within Scan2FixProvider");
  }
  return ctx;
}
