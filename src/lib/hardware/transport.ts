import { SIMULATOR_PRESETS, TELEMETRY_METRICS } from "../diagnostics/catalog";
import { evaluateMetricStatus } from "../diagnostics/engine";
import {
  AcousticSample,
  ApplianceCategory,
  SensorReading,
  SimulatorPreset,
} from "../diagnostics/types";

// Known BLE GATT UART services for Smart Power Meters, ESP32/PZEM bridges, and OBD-II BLE adapters
const BLE_UART_SERVICES = [
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "000018f0-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART (ESP32/Arduino BLE bridges)
];

export interface HardwareConnectionResult {
  ok: boolean;
  deviceName?: string;
  protocol?: string;
  error?: string;
}

export interface LiveTelemetryFrame {
  sensors: Record<string, SensorReading>;
  rawLog: string;
}

export function generateSimulatedFrame(
  preset: SimulatorPreset,
  category: ApplianceCategory,
  tick: number
): LiveTelemetryFrame {
  const now = Date.now();
  const wave = Math.sin(tick * 0.45);
  const jitter = (seed: number, amp: number) =>
    Number((Math.sin(tick * 0.9 + seed) * amp).toFixed(2));

  const sensors: Record<string, SensorReading> = {};

  TELEMETRY_METRICS.forEach((def, idx) => {
    const base = preset.baseMetrics[def.id];
    if (base === undefined) {
      sensors[def.id] = {
        id: def.id,
        value: null,
        rawFrame: "NO DATA",
        supported: false,
        status: "unsupported",
        timestamp: now,
      };
      return;
    }

    let delta = 0;
    if (def.id === "V_AC") delta = jitter(idx, 1.4);
    else if (def.id === "I_RMS") delta = jitter(idx, Math.max(0.05, base * 0.03));
    else if (def.id === "P_ACT") delta = Math.round(wave * Math.max(3, base * 0.025));
    else if (def.id === "PF") delta = jitter(idx, 0.01);
    else if (def.id === "TEMP_INT") delta = jitter(idx, 0.6);
    else if (def.id === "RPM") delta = base > 0 ? Math.round(wave * 28) : 0;
    else if (def.id === "V_RIPPLE") delta = Math.round(jitter(idx, 4));
    else if (def.id === "I_LEAK") delta = jitter(idx, 0.12);
    else delta = jitter(idx, 0.2);

    const rawVal = Math.max(0, Number((base + delta).toFixed(def.id === "PF" ? 2 : 1)));
    const val = def.id === "PF" ? Math.min(1, rawVal) : rawVal;
    const status = evaluateMetricStatus(def, val, category);

    const hexInt = Math.max(0, Math.round(val * 10))
      .toString(16)
      .toUpperCase()
      .padStart(4, "0");

    sensors[def.id] = {
      id: def.id,
      value: val,
      rawFrame: `${def.code} ${hexInt.slice(0, 2)} ${hexInt.slice(2)}`,
      supported: true,
      status,
      timestamp: now,
    };
  });

  return {
    sensors,
    rawLog: `RX [${preset.id}] V=${sensors.V_AC?.value}V I=${sensors.I_RMS?.value}A P=${sensors.P_ACT?.value}W PF=${sensors.PF?.value}`,
  };
}

export function getPresetById(id: string): SimulatorPreset {
  return SIMULATOR_PRESETS.find((p) => p.id === id) ?? SIMULATOR_PRESETS[0];
}

interface BleDeviceLike {
  name?: string;
  gatt?: {
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<unknown>;
    }>;
  };
}

interface NavigatorWithHardware extends Navigator {
  bluetooth?: {
    requestDevice: (opts: {
      acceptAllDevices: boolean;
      optionalServices: string[];
    }) => Promise<BleDeviceLike>;
  };
  serial?: {
    requestPort: () => Promise<{
      open: (opts: { baudRate: number }) => Promise<void>;
    }>;
  };
}

// Web Bluetooth connection helper (works with BLE Power Meters, ESP32 bridges, and BLE OBD-II adapters)
export async function connectBleHardware(): Promise<HardwareConnectionResult> {
  if (typeof navigator === "undefined" || !("bluetooth" in navigator)) {
    return {
      ok: false,
      error:
        "Web Bluetooth is not supported in this browser. Use Chrome/Edge on Desktop or Android over HTTPS, or switch to the Live Simulator.",
    };
  }

  try {
    const nav = navigator as NavigatorWithHardware;
    if (!nav.bluetooth) {
      return { ok: false, error: "Web Bluetooth API unavailable." };
    }
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_UART_SERVICES,
    });
    const server = await device.gatt?.connect();
    if (!server) {
      return { ok: false, error: "Could not open GATT server on selected BLE device." };
    }

    let matchedService = "Generic GATT";
    for (const svc of BLE_UART_SERVICES) {
      try {
        await server.getPrimaryService(svc);
        matchedService = svc.slice(4, 8).toUpperCase();
        break;
      } catch {
        // Try next UART service UUID
      }
    }

    return {
      ok: true,
      deviceName: device.name || "BLE Diagnostic Probe",
      protocol: `BLE GATT UART (${matchedService})`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "BLE pairing cancelled.";
    return { ok: false, error: msg };
  }
}

// Web Serial connection helper (works with USB Smart Meters, ESP32/PZEM-004T, Tasmota, and USB ELM327)
export async function connectSerialHardware(): Promise<HardwareConnectionResult> {
  if (typeof navigator === "undefined" || !("serial" in navigator)) {
    return {
      ok: false,
      error:
        "Web Serial is not supported in this browser. Use Chrome/Edge on Desktop over HTTPS, or switch to the Live Simulator.",
    };
  }

  try {
    const nav = navigator as NavigatorWithHardware;
    if (!nav.serial) {
      return { ok: false, error: "Web Serial API unavailable." };
    }
    const port = await nav.serial.requestPort();
    await port.open({ baudRate: 115200 });
    return {
      ok: true,
      deviceName: "USB Serial Telemetry Bridge",
      protocol: "Web Serial 115200 baud (JSON / ELM327)",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "USB Serial port selection cancelled.";
    return { ok: false, error: msg };
  }
}

// Built-in Microphone Acoustic / Hum / Rattle Analyzer via Web Audio API
export async function runAcousticMicCheck(): Promise<{
  ok: boolean;
  sample?: AcousticSample;
  error?: string;
}> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return {
      ok: false,
      error: "Microphone API unavailable in this browser context.",
    };
  }

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    const timeData = new Float32Array(analyser.fftSize);

    // Sample over 1.2 seconds
    await new Promise((r) => setTimeout(r, 1200));
    analyser.getByteFrequencyData(freqData);
    analyser.getFloatTimeDomainData(timeData);

    let peakBin = 0;
    let peakVal = 0;
    for (let i = 2; i < freqData.length; i++) {
      if (freqData[i] > peakVal) {
        peakVal = freqData[i];
        peakBin = i;
      }
    }

    const nyquist = audioCtx.sampleRate / 2;
    const peakHz = Math.round((peakBin / freqData.length) * nyquist);

    let sumSq = 0;
    for (let i = 0; i < timeData.length; i++) {
      sumSq += timeData[i] * timeData[i];
    }
    const rms = Math.sqrt(sumSq / timeData.length);
    const rmsDb = Math.max(25, Math.min(95, Math.round(90 + 20 * Math.log10(rms + 1e-5))));

    let verdict: AcousticSample["verdict"] = "normal";
    let anomalyScore = 10;
    let notes = "Smooth acoustic floor — no abnormal hum, rattle, or high-frequency whine detected.";

    if (peakHz >= 2500 && peakVal > 140) {
      verdict = "whine";
      anomalyScore = 68;
      notes = `High-frequency coil/bearing whine detected around ${peakHz} Hz (common in SMPS transformers or dry fan bearings).`;
    } else if (rmsDb >= 64) {
      verdict = "rattle";
      anomalyScore = 76;
      notes = `Elevated vibration/rattle level (${rmsDb} dB at ${peakHz} Hz) — inspect mounting pads, fan blades, or compressor mounts.`;
    } else if ((peakHz >= 45 && peakHz <= 125) && rmsDb >= 54) {
      verdict = "hum";
      anomalyScore = 52;
      notes = `Strong 50/100 Hz mains/compressor hum (${rmsDb} dB) — check capacitor or loose transformer laminations.`;
    }

    return {
      ok: true,
      sample: {
        timestamp: Date.now(),
        peakHz,
        rmsDb,
        anomalyScore,
        verdict,
        notes,
      },
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Microphone permission denied.";
    return { ok: false, error: msg };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => undefined);
    }
  }
}
