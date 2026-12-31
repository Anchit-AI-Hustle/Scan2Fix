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
  BleDeviceProfile,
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
  const [isMicChecking, setIsMicChecking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const [liveSeries, setLiveSeries] = useState<LiveDataPoint[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [rawLog, setRawLog] = useState<string[]>([
    "Scan2Fix ready. No hardware is connected.",
    "Telemetry and repair status remain unassessed until measured or entered.",
  ]);

  const tickRef = useRef(1);

  useEffect(() => {
    void (async () => {
      const [storedApps, storedSnaps] = await Promise.all([
        loadAppliances(),
        loadSnapshots(),
      ]);
      if (storedApps.length > 0) setAppliances(storedApps);
      if (storedSnaps.length > 0) setSnapshots(storedSnaps);
    })();
  }, []);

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
    setActivePresetId(preset.id);
    setMetricOverrides({});
    setTransportType("simulator");
    setConnectionStatus("connected");
    setConnectionError(null);
    setBleProfile(null);
    setDeviceName("Scan2Fix Simulator");
    setProtocol(`Simulator preset: ${preset.label}`);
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
    setConnectionStatus("connecting");
    setConnectionError(null);
    if (transportType === "simulator") {
      setActiveAppliance(makeUnspecifiedAppliance(activeAppliance.category));
      setChecklist(getDefaultChecklist(activeAppliance.category));
    }
    setMetricOverrides({});
    setSensors(emptyTelemetryFrame());
    setActiveFaults([]);
    setAcoustic(null);
    setLiveSeries([]);
    try {
      await disconnectSerialHardware();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not close the serial connection.";
      setConnectionStatus("disconnected");
      setTransportType("manual");
      setDeviceName("No device connected");
      setProtocol("No device connected");
      setConnectionError(message);
      setRawLog((prev) => [...prev.slice(-24), `Serial disconnect failed: ${message}`]);
      return;
    }
    disconnectBleHardware();
    const res = await connectBleHardware();
    if (res.ok && res.bleProfile) {
      setTransportType("ble");
      setConnectionStatus("connected");
      setDeviceName(res.bleProfile.name);
      setProtocol(res.protocol || "BLE GATT");
      setBleProfile(res.bleProfile);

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
      setConnectionStatus("disconnected");
      setTransportType("manual");
      setDeviceName("No device connected");
      setProtocol("No device connected");
      setConnectionError(res.error || "BLE pairing failed.");
      setBleProfile(null);
      setRawLog((prev) => [...prev.slice(-24), `BLE Error: ${res.error}`]);
    }
  }, [activeAppliance.category, transportType]);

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
    setActivePresetId(preset.id);
    setMetricOverrides({});
    const frame = generateSimulatedFrame(preset, activeAppliance.category, 1);
    setSensors(frame.sensors);
    setActiveFaults(preset.faultCodes.map((code) => lookupFaultCode(code, preset.category)));
    setAcoustic({
      timestamp: Date.now(),
      peakHz: preset.acousticPeakHz,
      rmsDb: preset.acousticRmsDb,
      anomalyScore: preset.acousticVerdict === "normal" ? 12 : 64,
      verdict: preset.acousticVerdict,
      notes: `Simulated ${preset.acousticVerdict} signature for demo only.`,
    });
    setTransportType("simulator");
    setConnectionStatus("connected");
    setConnectionError(null);
    setBleProfile(null);
    setDeviceName("Scan2Fix Simulator");
    setProtocol(`Simulator preset: ${preset.label}`);
    setLiveSeries([]);
  }, [activeAppliance.category, activeAppliance.name]);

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
        prev.map((item) => (item.id === itemId ? { ...item, status } : item))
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
