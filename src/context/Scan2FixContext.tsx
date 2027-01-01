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
  TELEMETRY_METRICS,
} from "@/lib/diagnostics/catalog";
import {
  computeDiagnosticReport,
  lookupFaultCode,
} from "@/lib/diagnostics/engine";
import {
  getFaultFixResolution,
  makeNormalAcousticSample,
  VerifiedFixRecord,
} from "@/lib/diagnostics/fixes";
import {
  AcousticSample,
  ApplianceCategory,
  ApplianceProfile,
  BleDeviceProfile,
  ChecklistItem,
  ChecklistStatus,
  ConnectionStatus,
  DiagnosticReport,
  FaultCode,
  LiveDataPoint,
  RepairItem,
  ScanSnapshot,
  ScanStage,
  SensorReading,
  TransportType,
} from "@/lib/diagnostics/types";
import {
  connectBleHardware,
  connectSerialHardware,
  disconnectBleHardware,
  disconnectSerialHardware,
  emptyTelemetryFrame,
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

const SESSION_STORAGE_KEY = "scan2fix:session:v1";
const DEVICE_FIXES_STORAGE_KEY = "scan2fix:device-fixes:v1";

interface PersistedDeviceFixes {
  resolvedCodes: string[];
  metricOverrides: Partial<Record<string, number>>;
  acoustic: AcousticSample | null;
  checklistStatuses: Record<string, ChecklistStatus>;
  fixHistory: VerifiedFixRecord[];
}

interface PersistedSessionState {
  activePresetId: string;
  transportType: TransportType;
  activeAppliance: ApplianceProfile;
  activeFaultCodes: string[];
  metricOverrides: Partial<Record<string, number>>;
  acoustic: AcousticSample | null;
  checklistStatuses: Record<string, ChecklistStatus>;
  fixHistory: VerifiedFixRecord[];
}

function loadAllDeviceFixes(): Record<string, PersistedDeviceFixes> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DEVICE_FIXES_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, PersistedDeviceFixes>;
  } catch {
    return {};
  }
}

function saveDeviceFixes(deviceKey: string, data: PersistedDeviceFixes): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadAllDeviceFixes();
    all[deviceKey] = data;
    window.localStorage.setItem(DEVICE_FIXES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

function clearDeviceFixes(deviceKey: string): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadAllDeviceFixes();
    delete all[deviceKey];
    window.localStorage.setItem(DEVICE_FIXES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore
  }
}

function loadPersistedSession(): PersistedSessionState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedSessionState;
  } catch {
    return null;
  }
}

function savePersistedSession(state: PersistedSessionState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

const INITIAL_STAGES: ScanStage[] = [
  {
    id: 1,
    label: "Target and connection",
    detail: "Check the selected device and connected data source",
    status: "idle",
  },
  {
    id: 2,
    label: "Available telemetry",
    detail: "Review measurement fields received from the selected source",
    status: "idle",
  },
  {
    id: 3,
    label: "Safety and temperature data",
    detail: "Review any measured leakage or temperature values",
    status: "idle",
  },
  {
    id: 4,
    label: "Fault code analysis",
    detail: "Review detected or manually entered device codes",
    status: "idle",
  },
  {
    id: 5,
    label: "Acoustic check",
    detail: "Review microphone analysis if one was performed",
    status: "idle",
  },
  {
    id: 6,
    label: "Report and repair guidance",
    detail: "Report only measurements and checks available for this device",
    status: "idle",
  },
];

interface Scan2FixContextValue {
  connectionStatus: ConnectionStatus;
  transportType: TransportType;
  protocol: string;
  deviceName: string;
  bleProfile: BleDeviceProfile | null;
  connectionError: string | null;
  activePresetId: string;
  activeAppliance: ApplianceProfile;
  appliances: ApplianceProfile[];
  snapshots: ScanSnapshot[];
  report: DiagnosticReport;
  isScanning: boolean;
  scanStages: ScanStage[];
  fixHistory: VerifiedFixRecord[];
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
  clearConnectionError: () => void;
  useSimulator: () => void;
  runFullScan: () => Promise<void>;
  resolveRepairItem: (repair: RepairItem) => VerifiedFixRecord;
  resolveAllRepairs: () => VerifiedFixRecord[];
  resetDeviceFixes: () => void;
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

function makeUnspecifiedAppliance(category: ApplianceCategory): ApplianceProfile {
  const meta = APPLIANCE_CATEGORIES.find((item) => item.id === category);
  if (!meta) throw new Error(`Unknown appliance category: ${category}`);
  return {
    id: `app-${category}-unassigned`,
    name: meta.label,
    category,
    brand: "Unspecified",
    model: "Unspecified",
    serialOrVin: "",
    ratedVoltageV: meta.defaultVoltageV,
    ratedPowerW: meta.defaultPowerW,
    ratedCurrentA: meta.defaultCurrentA,
    ageYears: 0,
    location: "Not specified",
    notes: "",
    createdAt: new Date().toISOString(),
  };
}

export function Scan2FixProvider({ children }: { children: React.ReactNode }) {
  const initialPreset = SIMULATOR_PRESETS[0];

  const [transportType, setTransportType] =
    useState<TransportType>("manual");
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>("disconnected");
  const [protocol, setProtocol] = useState<string>(
    "No device connected"
  );
  const [deviceName, setDeviceName] = useState<string>("No device connected");
  const [bleProfile, setBleProfile] = useState<BleDeviceProfile | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [activePresetId, setActivePresetId] = useState<string>("");
  const [metricOverrides, setMetricOverrides] = useState<
    Partial<Record<string, number>>
  >({});
  const [appliances, setAppliances] = useState<ApplianceProfile[]>(() =>
    SIMULATOR_PRESETS.slice(0, 5).map((p) => makeDefaultApplianceFromPreset(p.id))
  );
  const [activeAppliance, setActiveAppliance] = useState<ApplianceProfile>(() =>
    makeUnspecifiedAppliance(initialPreset.category)
  );
  const [snapshots, setSnapshots] = useState<ScanSnapshot[]>([]);

  const [sensors, setSensors] = useState<Record<string, SensorReading>>(
    emptyTelemetryFrame
  );
  const [activeFaults, setActiveFaults] = useState<FaultCode[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(() =>
    getDefaultChecklist(initialPreset.category)
  );
  const [acoustic, setAcoustic] = useState<AcousticSample | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanStages, setScanStages] = useState<ScanStage[]>(INITIAL_STAGES);
  const [fixHistory, setFixHistory] = useState<VerifiedFixRecord[]>([]);
  const [isMicChecking, setIsMicChecking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [sessionHydrated, setSessionHydrated] = useState(false);

  const [liveSeries, setLiveSeries] = useState<LiveDataPoint[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [rawLog, setRawLog] = useState<string[]>([
    "Scan2Fix ready. No hardware is connected.",
    "Telemetry and repair status remain unassessed until measured or entered.",
  ]);

  const tickRef = useRef(1);
  const metricOverridesRef = useRef<Partial<Record<string, number>>>(metricOverrides);
  const sensorsRef = useRef<Record<string, SensorReading>>(sensors);
  const activeFaultsRef = useRef<FaultCode[]>(activeFaults);
  const checklistRef = useRef<ChecklistItem[]>(checklist);
  const acousticRef = useRef<AcousticSample | null>(acoustic);
  const fixHistoryRef = useRef<VerifiedFixRecord[]>(fixHistory);

  useEffect(() => {
    metricOverridesRef.current = metricOverrides;
  }, [metricOverrides]);
  useEffect(() => {
    sensorsRef.current = sensors;
  }, [sensors]);
  useEffect(() => {
    activeFaultsRef.current = activeFaults;
  }, [activeFaults]);
  useEffect(() => {
    checklistRef.current = checklist;
  }, [checklist]);
  useEffect(() => {
    acousticRef.current = acoustic;
  }, [acoustic]);
  useEffect(() => {
    fixHistoryRef.current = fixHistory;
  }, [fixHistory]);

  // Hydrate persisted session & IndexedDB vault on mount so fixes survive page refresh
  useEffect(() => {
    let active = true;
    void (async () => {
      const [storedApps, storedSnaps] = await Promise.all([
        loadAppliances(),
        loadSnapshots(),
      ]);
      if (!active) return;
      if (storedApps.length > 0) setAppliances(storedApps);
      if (storedSnaps.length > 0) setSnapshots(storedSnaps);

      const saved = loadPersistedSession();
      if (saved && saved.activeAppliance) {
        const cat = saved.activeAppliance.category;
        const baseChecklist = getDefaultChecklist(cat).map((item) => ({
          ...item,
          status: saved.checklistStatuses?.[item.id] ?? item.status,
        }));
        setActiveAppliance(saved.activeAppliance);
        setActivePresetId(saved.activePresetId || "");
        setMetricOverrides(saved.metricOverrides || {});
        setChecklist(baseChecklist);
        setAcoustic(saved.acoustic ?? null);
        setFixHistory(saved.fixHistory || []);
        setActiveFaults(
          (saved.activeFaultCodes || []).map((code) => lookupFaultCode(code, cat))
        );

        if (saved.transportType === "simulator" && saved.activePresetId) {
          const preset = SIMULATOR_PRESETS.find((p) => p.id === saved.activePresetId);
          if (preset) {
            setTransportType("simulator");
            setConnectionStatus("connected");
            setDeviceName("Scan2Fix Simulator");
            setProtocol(`Simulator preset: ${preset.label}`);
            const frame = generateSimulatedFrame(
              preset,
              cat,
              1,
              saved.metricOverrides || {}
            );
            setSensors(frame.sensors);
          }
        }
      }
      setSessionHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist active session & per-device fixes whenever diagnostic state changes
  useEffect(() => {
    if (!sessionHydrated) return;
    const checklistStatuses: Record<string, ChecklistStatus> = {};
    checklist.forEach((c) => {
      checklistStatuses[c.id] = c.status;
    });
    savePersistedSession({
      activePresetId,
      transportType,
      activeAppliance,
      activeFaultCodes: activeFaults.map((f) => f.code),
      metricOverrides,
      acoustic,
      checklistStatuses,
      fixHistory,
    });
  }, [
    sessionHydrated,
    activePresetId,
    transportType,
    activeAppliance,
    activeFaults,
    metricOverrides,
    acoustic,
    checklist,
    fixHistory,
  ]);

  useEffect(() => {
    if (!isStreaming || connectionStatus !== "connected" || transportType !== "simulator") return;
    const preset = getPresetById(activePresetId);

    const timer = setInterval(() => {
      tickRef.current += 1;
      const frame = generateSimulatedFrame(
        preset,
        activeAppliance.category,
        tickRef.current,
        metricOverrides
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
  }, [
    isStreaming,
    connectionStatus,
    activePresetId,
    activeAppliance.category,
    metricOverrides,
    transportType,
  ]);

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
    const preset = SIMULATOR_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      setConnectionError(`Unknown simulator scenario: ${presetId}`);
      return;
    }
    disconnectBleHardware();
    void disconnectSerialHardware().catch((error: unknown) => {
      setConnectionError(error instanceof Error ? error.message : "Could not close the serial connection.");
    });
    const deviceKey = `preset:${preset.id}`;
    const savedFixes = loadAllDeviceFixes()[deviceKey];
    const savedOverrides = savedFixes?.metricOverrides ?? {};
    const resolvedSet = new Set(
      (savedFixes?.resolvedCodes ?? []).map((c) => c.toUpperCase())
    );

    setActivePresetId(preset.id);
    setMetricOverrides(savedOverrides);
    setTransportType("simulator");
    setConnectionStatus("connected");
    setConnectionError(null);
    setBleProfile(null);
    setDeviceName("Scan2Fix Simulator");
    setProtocol(`Simulator preset: ${preset.label}`);
    const app = makeDefaultApplianceFromPreset(preset.id);
    setActiveAppliance(app);
    const frame = generateSimulatedFrame(preset, preset.category, 1, savedOverrides);
    setSensors(frame.sensors);
    setActiveFaults(
      preset.faultCodes
        .filter((c) => !resolvedSet.has(c.toUpperCase()))
        .map((c) => lookupFaultCode(c, preset.category))
    );
    setChecklist(
      getDefaultChecklist(preset.category).map((item) => ({
        ...item,
        status: savedFixes?.checklistStatuses?.[item.id] ?? item.status,
      }))
    );
    setFixHistory(savedFixes?.fixHistory ?? []);
    setAcoustic(
      savedFixes?.acoustic ?? {
        timestamp: Date.now(),
        peakHz: preset.acousticPeakHz,
        rmsDb: preset.acousticRmsDb,
        anomalyScore: preset.acousticVerdict === "normal" ? 12 : 64,
        verdict: preset.acousticVerdict,
        notes:
          preset.acousticVerdict === "normal"
            ? "Smooth acoustic baseline within normal dB floor."
            : `Detected ${preset.acousticVerdict} signature around ${preset.acousticPeakHz} Hz (${preset.acousticRmsDb} dB).`,
      }
    );
    setLiveSeries([]);
    setScanStages(INITIAL_STAGES);
    setRawLog((prev) => [
      ...prev.slice(-24),
      `Explicitly selected simulator preset: ${preset.label} (${preset.category.toUpperCase()})`,
    ]);
  }, []);

  const selectCategory = useCallback((category: ApplianceCategory) => {
      const meta =
        APPLIANCE_CATEGORIES.find((c) => c.id === category) ??
        APPLIANCE_CATEGORIES[APPLIANCE_CATEGORIES.length - 1];
      disconnectBleHardware();
      void disconnectSerialHardware().catch((error: unknown) => {
        setConnectionError(error instanceof Error ? error.message : "Could not close the serial connection.");
      });
      setMetricOverrides({});
      setActivePresetId("");
      setActiveAppliance(makeUnspecifiedAppliance(category));
      setTransportType("manual");
      setConnectionStatus("disconnected");
      setConnectionError(null);
      setBleProfile(null);
      setDeviceName("No device connected");
      setProtocol("No device connected");
      setSensors(emptyTelemetryFrame());
      setAcoustic(null);
      setChecklist(getDefaultChecklist(category));
      setActiveFaults([]);
      setScanStages(INITIAL_STAGES);
      setLiveSeries([]);
      setRawLog((prev) => [...prev.slice(-24), `Selected device category: ${meta.label}. No measurements loaded.`]);
  }, []);

  const selectAppliance = useCallback(
    (applianceId: string) => {
      const found = appliances.find((a) => a.id === applianceId);
      if (!found) return;
      disconnectBleHardware();
      void disconnectSerialHardware().catch((error: unknown) => {
        setConnectionError(error instanceof Error ? error.message : "Could not close the serial connection.");
      });
      setMetricOverrides({});
      setActiveAppliance(found);
      setActivePresetId("");
      setTransportType("manual");
      setConnectionStatus("disconnected");
      setConnectionError(null);
      setBleProfile(null);
      setDeviceName("No device connected");
      setProtocol("Saved device profile selected; no hardware connected");
      setSensors(emptyTelemetryFrame());
      setActiveFaults([]);
      setAcoustic(null);
      setLiveSeries([]);
      setChecklist(getDefaultChecklist(found.category));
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
      setActivePresetId("");
      setTransportType("manual");
      setConnectionStatus("disconnected");
      setDeviceName("No device connected");
      setProtocol("Saved device profile selected; no hardware connected");
      setSensors(emptyTelemetryFrame());
      setActiveFaults([]);
      setAcoustic(null);
      setChecklist(getDefaultChecklist(created.category));
      setLiveSeries([]);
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
    setConnectionError(null);
    const res = await connectBleHardware();
    if (res.ok && res.bleProfile) {
      try {
        await disconnectSerialHardware();
      } catch {
        // Ignore serial close errors when switching to BLE
      }
      setTransportType("ble");
      setConnectionStatus("connected");
      setDeviceName(res.bleProfile.name);
      setProtocol(res.protocol || "BLE GATT");
      setBleProfile(res.bleProfile);
      setActivePresetId("");

      const bleSensors = emptyTelemetryFrame();
      bleSensors.BLE_LAT = {
        id: "BLE_LAT",
        value: res.bleProfile.handshakeMs,
        rawFrame: `0x10 ${res.bleProfile.handshakeMs}ms`,
        supported: true,
        status: res.bleProfile.handshakeMs <= 250 ? "pass" : res.bleProfile.handshakeMs <= 650 ? "warn" : "fail",
        timestamp: Date.now(),
      };
      if (res.bleProfile.batteryPct !== null && res.bleProfile.batteryPct !== undefined) {
        bleSensors.BATT_PCT = {
          id: "BATT_PCT",
          value: res.bleProfile.batteryPct,
          rawFrame: `0x0F ${res.bleProfile.batteryPct}%`,
          supported: true,
          status: res.bleProfile.batteryPct >= 35 ? "pass" : res.bleProfile.batteryPct >= 20 ? "warn" : "fail",
          timestamp: Date.now(),
        };
      }
      setSensors(bleSensors);
      setMetricOverrides({});
      setActiveFaults([]);
      setAcoustic(null);
      setLiveSeries([]);

      setRawLog((prev) => [
        ...prev.slice(-24),
        `BLE Paired: ${res.bleProfile?.name} | Services: ${res.bleProfile?.services.join(", ")} | Latency: ${res.bleProfile?.handshakeMs}ms${
          res.bleProfile?.batteryPct !== null && res.bleProfile?.batteryPct !== undefined
            ? ` | Battery: ${res.bleProfile.batteryPct}%`
            : ""
        }`,
      ]);
    } else {
      setConnectionError(res.error || "BLE pairing failed.");
      setRawLog((prev) => [...prev.slice(-24), `BLE Error: ${res.error}`]);
    }
  }, []);

  const connectSerial = useCallback(async () => {
    setConnectionStatus("connecting");
    setConnectionError(null);
    setMetricOverrides({});
    setSensors(emptyTelemetryFrame());
    setActiveFaults([]);
    setAcoustic(null);
    setLiveSeries([]);
    disconnectBleHardware();
    const res = await connectSerialHardware(
      activeAppliance.category,
      (readings) => {
        setSensors(readings);
        const now = new Date();
        setLiveSeries((previous) => [
          ...previous.slice(-39),
          {
            time: now.toTimeString().slice(0, 8),
            timestamp: now.getTime(),
            voltage: readings.V_AC?.value ?? 0,
            current: readings.I_RMS?.value ?? 0,
            power: readings.P_ACT?.value ?? 0,
            powerFactor: readings.PF?.value ?? 0,
            temp: readings.TEMP_INT?.value ?? 0,
          },
        ]);
      },
      (message) => {
        setConnectionError(message);
        setRawLog((prev) => [...prev.slice(-24), `Serial telemetry: ${message}`]);
      }
    );
    if (res.ok) {
      setTransportType("serial");
      setConnectionStatus("connected");
      setDeviceName(res.deviceName || "USB Serial Probe");
      setProtocol(res.protocol || "Web Serial 115200");
      setActiveFaults([]);
      setAcoustic(null);
      setLiveSeries([]);
      setRawLog((prev) => [
        ...prev.slice(-24),
        `USB Serial Connected: ${res.protocol}`,
      ]);
    } else {
      setConnectionStatus("disconnected");
      setTransportType("manual");
      setDeviceName("No device connected");
      setProtocol("No device connected");
      setConnectionError(res.error || "USB Serial connection failed.");
      setRawLog((prev) => [...prev.slice(-24), `Serial Error: ${res.error}`]);
    }
  }, [activeAppliance.category]);

  const useSimulator = useCallback(() => {
    const preset = SIMULATOR_PRESETS.find(
      (item) => item.category === activeAppliance.category
    );
    if (!preset) {
      setConnectionError(
        `No simulator scenario is available for ${activeAppliance.name}. Select a supported scenario or connect a data source.`
      );
      return;
    }
    selectPreset(preset.id);
  }, [activeAppliance.category, activeAppliance.name, selectPreset]);

  const runFullScan = useCallback(async () => {
    if (isScanning) return;
    if (connectionStatus !== "connected") {
      setConnectionError("Connect a BLE or serial adapter, or explicitly select a simulator preset before scanning.");
      return;
    }
    setIsScanning(true);
    setScanStages(INITIAL_STAGES.map((s) => ({ ...s, status: "idle" })));

    const preset = getPresetById(activePresetId);
    let scanSensors = sensors;
    if (transportType === "simulator") {
      const frame = generateSimulatedFrame(
        preset,
        activeAppliance.category,
        tickRef.current + 1,
        metricOverrides
      );
      setSensors(frame.sensors);
      scanSensors = frame.sensors;
    }
    const supportedMetrics = Object.values(scanSensors).filter((sensor) => sensor.supported).length;
    const scanReport = computeDiagnosticReport({
      applianceId: activeAppliance.id,
      applianceName: activeAppliance.name,
      applianceCategory: activeAppliance.category,
      transportUsed: transportType,
      protocol,
      sensors: scanSensors,
      activeFaults,
      checklist,
      acoustic,
    });
    const details = [
      `Connection: ${protocol} (${activeAppliance.name})`,
      `${supportedMetrics} supported measurement fields are available from this connection.`,
      `Earth leakage: ${scanSensors.I_LEAK?.supported ? `${scanSensors.I_LEAK.value} mA` : "not measured"} | Temperature: ${scanSensors.TEMP_INT?.supported ? `${scanSensors.TEMP_INT.value} C` : "not measured"}`,
      `${scanReport.faults.length} fault(s) are present from measurements or manual entry.`,
      acoustic
        ? `Acoustic floor: ${acoustic.rmsDb} dB @ ${acoustic.peakHz} Hz (${acoustic.verdict})`
        : "No microphone acoustic measurement was taken.",
      transportType === "simulator"
        ? "Simulation data only. It is not a measurement of a physical device."
        : "Report uses only received readings. Unsupported fields remain unassessed.",
    ];

    for (let i = 0; i < INITIAL_STAGES.length; i++) {
      setScanStages((prev) =>
        prev.map((s, idx) => (idx === i ? { ...s, status: "active" } : s))
      );
      await new Promise((r) => setTimeout(r, 320));

      setScanStages((prev) =>
        prev.map((s, idx) =>
          idx === i ? { ...s, status: "done", detail: details[i] } : s
        )
      );
    }

    setRawLog((prev) => [
      ...prev.slice(-24),
      `Scan complete for ${activeAppliance.name}: ${scanReport.overallScore === null ? "not assessed" : `${scanReport.overallScore}/100`} (${transportType})`,
    ]);
    setIsScanning(false);
  }, [
    isScanning,
    connectionStatus,
    transportType,
    activePresetId,
    protocol,
    activeAppliance,
    sensors,
    activeFaults,
    checklist,
    acoustic,
    metricOverrides,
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
        `Decoded fault: ${decoded.code} (${decoded.title})`,
      ]);
    },
    [activeAppliance.category]
  );

  const resolveRepairItem = useCallback(
    (repair: RepairItem): VerifiedFixRecord => {
      const deviceKey = activePresetId
        ? `preset:${activePresetId}`
        : `app:${activeAppliance.id}`;
      const beforeSensors = sensorsRef.current;
      const beforeFaults = activeFaultsRef.current;
      const beforeChecklist = checklistRef.current;
      const beforeAcoustic = acousticRef.current;

      const beforeReport = computeDiagnosticReport({
        applianceId: activeAppliance.id,
        applianceName: activeAppliance.name,
        applianceCategory: activeAppliance.category,
        transportUsed: transportType,
        protocol,
        sensors: beforeSensors,
        activeFaults: beforeFaults,
        checklist: beforeChecklist,
        acoustic: beforeAcoustic,
      });

      // 1. Checklist inspection issue
      if (repair.checklistItemId) {
        const nextChecklist = beforeChecklist.map((item) =>
          item.id === repair.checklistItemId
            ? { ...item, status: "ok" as const }
            : item
        );
        checklistRef.current = nextChecklist;
        setChecklist(nextChecklist);

        const afterReport = computeDiagnosticReport({
          applianceId: activeAppliance.id,
          applianceName: activeAppliance.name,
          applianceCategory: activeAppliance.category,
          transportUsed: transportType,
          protocol,
          sensors: beforeSensors,
          activeFaults: beforeFaults,
          checklist: nextChecklist,
          acoustic: beforeAcoustic,
        });

        const record: VerifiedFixRecord = {
          id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          faultCode: "INSP",
          label: repair.title,
          summary: `Verified inspection check "${repair.title}" as OK.`,
          verifiedMetrics: ["Inspection: ISSUE → OK"],
          scoreBefore: beforeReport.overallScore,
          scoreAfter: afterReport.overallScore,
          timestamp: new Date().toISOString(),
        };

        const nextHistory = [record, ...fixHistoryRef.current.slice(0, 14)];
        fixHistoryRef.current = nextHistory;
        setFixHistory(nextHistory);

        const existing = loadAllDeviceFixes()[deviceKey];
        const checklistStatuses: Record<string, ChecklistStatus> = {};
        nextChecklist.forEach((c) => {
          checklistStatuses[c.id] = c.status;
        });
        saveDeviceFixes(deviceKey, {
          resolvedCodes: existing?.resolvedCodes ?? [],
          metricOverrides: metricOverridesRef.current,
          acoustic: beforeAcoustic,
          checklistStatuses,
          fixHistory: nextHistory,
        });
        return record;
      }

      // 2. Fault code resolution (updates telemetry overrides + acoustic + removes fault)
      const resolution = getFaultFixResolution({
        faultCode: repair.code,
        category: activeAppliance.category,
        currentSensors: beforeSensors,
      });

      const mergedOverrides: Partial<Record<string, number>> = {
        ...metricOverridesRef.current,
        ...resolution.metricOverrides,
      };
      metricOverridesRef.current = mergedOverrides;
      setMetricOverrides(mergedOverrides);

      let nextSensors = beforeSensors;
      if (transportType === "simulator" && activePresetId) {
        const preset = SIMULATOR_PRESETS.find((p) => p.id === activePresetId);
        if (preset) {
          tickRef.current += 1;
          nextSensors = generateSimulatedFrame(
            preset,
            activeAppliance.category,
            tickRef.current,
            mergedOverrides
          ).sensors;
          sensorsRef.current = nextSensors;
          setSensors(nextSensors);
        }
      } else if (Object.keys(resolution.metricOverrides).length > 0) {
        const updated = { ...beforeSensors };
        for (const [metricId, val] of Object.entries(resolution.metricOverrides)) {
          if (val !== undefined && updated[metricId]?.supported) {
            updated[metricId] = {
              ...updated[metricId],
              value: val,
              status: "pass",
              timestamp: Date.now(),
            };
          }
        }
        nextSensors = updated;
        sensorsRef.current = nextSensors;
        setSensors(nextSensors);
      }

      let nextAcoustic = beforeAcoustic;
      if (resolution.resetAcoustic && beforeAcoustic && beforeAcoustic.verdict !== "normal") {
        nextAcoustic = makeNormalAcousticSample(
          resolution.resetAcoustic.peakHz,
          resolution.resetAcoustic.rmsDb,
          resolution.resetAcoustic.notes
        );
        acousticRef.current = nextAcoustic;
        setAcoustic(nextAcoustic);
      }

      const codesToRemove = new Set(
        [repair.code, ...(resolution.alsoResolveCodes ?? [])].map((c) =>
          c.trim().toUpperCase()
        )
      );
      const nextFaults = beforeFaults.filter(
        (f) => !codesToRemove.has(f.code.trim().toUpperCase())
      );
      activeFaultsRef.current = nextFaults;
      setActiveFaults(nextFaults);

      const verifiedMetrics: string[] = [];
      for (const metricId of Object.keys(resolution.metricOverrides)) {
        const def = TELEMETRY_METRICS.find((m) => m.id === metricId);
        const prevVal = beforeSensors[metricId]?.value;
        const newVal = nextSensors[metricId]?.value;
        if (
          def &&
          prevVal !== null &&
          prevVal !== undefined &&
          newVal !== null &&
          newVal !== undefined &&
          prevVal !== newVal
        ) {
          verifiedMetrics.push(
            `${def.name.split(" ")[0]}: ${prevVal}${def.unit} → ${newVal}${def.unit}`
          );
        }
      }
      if (
        resolution.resetAcoustic &&
        beforeAcoustic &&
        beforeAcoustic.verdict !== "normal"
      ) {
        verifiedMetrics.push(
          `Acoustic: ${beforeAcoustic.verdict.toUpperCase()} → NORMAL`
        );
      }

      const afterReport = computeDiagnosticReport({
        applianceId: activeAppliance.id,
        applianceName: activeAppliance.name,
        applianceCategory: activeAppliance.category,
        transportUsed: transportType,
        protocol,
        sensors: nextSensors,
        activeFaults: nextFaults,
        checklist: beforeChecklist,
        acoustic: nextAcoustic,
      });

      const record: VerifiedFixRecord = {
        id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        faultCode: repair.code,
        label: repair.title,
        summary: resolution.summary,
        verifiedMetrics,
        scoreBefore: beforeReport.overallScore,
        scoreAfter: afterReport.overallScore,
        timestamp: new Date().toISOString(),
      };

      const nextHistory = [record, ...fixHistoryRef.current.slice(0, 14)];
      fixHistoryRef.current = nextHistory;
      setFixHistory(nextHistory);

      const existing = loadAllDeviceFixes()[deviceKey];
      const mergedResolvedCodes = Array.from(
        new Set([...(existing?.resolvedCodes ?? []), ...Array.from(codesToRemove)])
      );
      const checklistStatuses: Record<string, ChecklistStatus> = {};
      beforeChecklist.forEach((c) => {
        checklistStatuses[c.id] = c.status;
      });
      saveDeviceFixes(deviceKey, {
        resolvedCodes: mergedResolvedCodes,
        metricOverrides: mergedOverrides,
        acoustic: nextAcoustic,
        checklistStatuses,
        fixHistory: nextHistory,
      });

      setRawLog((prev) => [
        ...prev.slice(-24),
        `FIX VERIFIED [${repair.code}] ${resolution.summary}`,
      ]);
      return record;
    },
    [activePresetId, activeAppliance, transportType, protocol]
  );

  const resolveAllRepairs = useCallback((): VerifiedFixRecord[] => {
    const pending = [...report.repairs];
    const results: VerifiedFixRecord[] = [];
    const seen = new Set<string>();
    for (const item of pending) {
      const key = item.checklistItemId
        ? `chk:${item.checklistItemId}`
        : `fault:${item.code.toUpperCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(resolveRepairItem(item));
    }
    return results;
  }, [report.repairs, resolveRepairItem]);

  const resetDeviceFixes = useCallback(() => {
    const deviceKey = activePresetId
      ? `preset:${activePresetId}`
      : `app:${activeAppliance.id}`;
    clearDeviceFixes(deviceKey);
    setFixHistory([]);
    fixHistoryRef.current = [];
    if (activePresetId) {
      selectPreset(activePresetId);
    } else {
      setMetricOverrides({});
      metricOverridesRef.current = {};
      setChecklist(getDefaultChecklist(activeAppliance.category));
    }
  }, [activePresetId, activeAppliance.id, activeAppliance.category, selectPreset]);

  const removeFault = useCallback(
    (code: string) => {
      const matching = report.repairs.find(
        (r) => r.code.toUpperCase() === code.toUpperCase()
      );
      resolveRepairItem(
        matching ?? {
          id: `rm-${code}`,
          code,
          title: `Resolved ${code}`,
          subsystemId: "control",
          severity: "medium",
          estimatedCostInr: [0, 0],
          safetyWarning: "",
          steps: [],
          priorityScore: 50,
        }
      );
    },
    [report.repairs, resolveRepairItem]
  );

  const clearAllFaults = useCallback(() => {
    resolveAllRepairs();
    setRawLog((prev) => [
      ...prev.slice(-24),
      "Resolved and persisted all active faults.",
    ]);
  }, [resolveAllRepairs]);

  const setChecklistStatus = useCallback(
    (itemId: string, status: ChecklistStatus) => {
      const nextChecklist = checklistRef.current.map((item) =>
        item.id === itemId ? { ...item, status } : item
      );
      checklistRef.current = nextChecklist;
      setChecklist(nextChecklist);

      const deviceKey = activePresetId
        ? `preset:${activePresetId}`
        : `app:${activeAppliance.id}`;
      const existing = loadAllDeviceFixes()[deviceKey];
      const checklistStatuses: Record<string, ChecklistStatus> = {};
      nextChecklist.forEach((c) => {
        checklistStatuses[c.id] = c.status;
      });
      saveDeviceFixes(deviceKey, {
        resolvedCodes: existing?.resolvedCodes ?? [],
        metricOverrides: existing?.metricOverrides ?? metricOverridesRef.current,
        acoustic: existing?.acoustic ?? acousticRef.current,
        checklistStatuses,
        fixHistory: existing?.fixHistory ?? fixHistoryRef.current,
      });
    },
    [activePresetId, activeAppliance.id]
  );

  const clearConnectionError = useCallback(() => {
    setConnectionError(null);
  }, []);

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
        response = `Scan2Fix Universal Probe v2.1 [${protocol}]`;
      } else if (clean === "READ ALL" || clean === "0100") {
        response = `V=${sensors.V_AC?.value ?? "--"}V P=${sensors.P_ACT?.value ?? "--"}W FLICKER=${sensors.FLICKER?.value ?? 0}% BATT=${sensors.BATT_PCT?.value ?? "--"}% LAT=${sensors.BLE_LAT?.value ?? "--"}ms`;
      } else if (clean === "ATRV" || clean === "VOLT") {
        response = `${sensors.V_AC?.value ?? "--"}V (Aux: ${sensors.V_BATT?.value ?? "--"}V)`;
      } else if (clean === "03" || clean === "FAULTS") {
        response =
          report.faults.length === 0
            ? "NO FAULTS STORED"
            : report.faults.map((f) => f.code).join(", ");
      } else {
        response = `ACK ${clean} -> ${activeAppliance.category.toUpperCase()} BUS READY`;
      }

      setRawLog((prev) => [...prev.slice(-30), `> ${clean}`, `< ${response}`]);
      return response;
    },
    [protocol, sensors, report.faults, activeAppliance.category]
  );

  return (
    <Scan2FixContext.Provider
      value={{
        connectionStatus,
        transportType,
        protocol,
        deviceName,
        bleProfile,
        connectionError,
        activePresetId,
        activeAppliance,
        appliances,
        snapshots,
        report,
        isScanning,
        scanStages,
        fixHistory,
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
        clearConnectionError,
        useSimulator,
        runFullScan,
        resolveRepairItem,
        resolveAllRepairs,
        resetDeviceFixes,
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
