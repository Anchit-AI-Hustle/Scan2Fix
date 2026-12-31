import { SIMULATOR_PRESETS, TELEMETRY_METRICS } from "../diagnostics/catalog";
import { evaluateMetricStatus } from "../diagnostics/engine";
import {
  AcousticSample,
  ApplianceCategory,
  BleDeviceProfile,
  SensorReading,
  SimulatorPreset,
} from "../diagnostics/types";

// Standard device metadata services and known IoT service identifiers for discovery.
const BLE_STANDARD_AND_IOT_SERVICES = [
  "battery_service", // 0x180F - real battery level %
  "device_information", // 0x180A - manufacturer, model, firmware
  "environmental_sensing", // 0x181A
  "automation_io", // 0x1815
  "0000fff0-0000-1000-8000-00805f9b34fb", // Smart lights / power meters / OBD-II
  "0000ffe0-0000-1000-8000-00805f9b34fb", // BLE UART / LED controllers
  "0000ffb0-0000-1000-8000-00805f9b34fb", // Smart bulbs / RGB strips
  "0000fe95-0000-1000-8000-00805f9b34fb", // Mi / Yeelight / IoT sensors
  "000018f0-0000-1000-8000-00805f9b34fb", // OBD-II BLE
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART (ESP32 / Arduino)
];

export interface HardwareConnectionResult {
  ok: boolean;
  deviceName?: string;
  protocol?: string;
  bleProfile?: BleDeviceProfile;
  error?: string;
}

export interface LiveTelemetryFrame {
  sensors: Record<string, SensorReading>;
  rawLog: string;
}

interface BleCharacteristicLike {
  uuid: string;
  properties?: {
    read?: boolean;
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  readValue: () => Promise<DataView>;
  writeValue?: (data: Uint8Array) => Promise<void>;
  writeValueWithoutResponse?: (data: Uint8Array) => Promise<void>;
}

interface BleServiceLike {
  uuid: string;
  getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
}

interface BleDeviceLike {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<BleServiceLike>;
      getPrimaryServices?: () => Promise<BleServiceLike[]>;
    }>;
    disconnect: () => void;
  };
}

interface NavigatorWithHardware extends Omit<Navigator, "bluetooth"> {
  bluetooth?: {
    requestDevice: (opts: {
      acceptAllDevices: boolean;
      optionalServices: string[];
    }) => Promise<BleDeviceLike>;
  };
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

interface SerialPortLike {
  open: (opts: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable?: ReadableStream<Uint8Array> | null;
}

let activeSerialPort: SerialPortLike | null = null;
let activeSerialReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let activeSerialReadTask: Promise<void> | null = null;
let serialExpectedClose = false;

export function emptyTelemetryFrame(): Record<string, SensorReading> {
  return Object.fromEntries(
    TELEMETRY_METRICS.map((metric) => [
      metric.id,
      {
        id: metric.id,
        value: null,
        rawFrame: "NO DATA",
        supported: false,
        status: "unsupported",
        timestamp: Date.now(),
      },
    ])
  );
}

export function parseSerialTelemetryLine(
  line: string,
  category: ApplianceCategory
): Record<string, SensorReading> | null {
  let payload: unknown;
  try {
    payload = JSON.parse(line);
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;

  const values = payload as Record<string, unknown>;
  const readings = emptyTelemetryFrame();
  let supportedCount = 0;
  const now = Date.now();
  for (const metric of TELEMETRY_METRICS) {
    const value = values[metric.id];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    readings[metric.id] = {
      id: metric.id,
      value,
      rawFrame: `${metric.id}=${value}`,
      supported: true,
      status: evaluateMetricStatus(metric, value, category),
      timestamp: now,
    };
    supportedCount += 1;
  }
  return supportedCount > 0 ? readings : null;
}

async function readSerialTelemetry(
  port: SerialPortLike,
  category: ApplianceCategory,
  onFrame: (readings: Record<string, SensorReading>) => void,
  onError: (message: string) => void
) {
  if (!port.readable) {
    onError("Serial port has no readable stream. Check the adapter and reconnect.");
    return;
  }
  const reader = port.readable.getReader();
  activeSerialReader = reader;
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (activeSerialPort === port) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const readings = parseSerialTelemetryLine(line, category);
        if (readings) {
          onFrame(readings);
        } else {
          onError("Serial data was not valid JSON-line telemetry. Expected numeric metric fields such as V_AC and I_RMS.");
        }
      }
    }
  } catch (error) {
    if (!serialExpectedClose) {
      onError(error instanceof Error ? error.message : "Serial telemetry stopped unexpectedly.");
    }
  } finally {
    if (activeSerialReader === reader) activeSerialReader = null;
    reader.releaseLock();
  }
}

// Keep the selected BLE device so the user can explicitly disconnect it.
let activeBleDevice: BleDeviceLike | null = null;

function decodeUtf8(view: DataView): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  return new TextDecoder("utf-8").decode(bytes).replace(/\0/g, "").trim();
}

export function generateSimulatedFrame(
  preset: SimulatorPreset,
  category: ApplianceCategory,
  tick: number,
  overrides?: Partial<Record<string, number>>
): LiveTelemetryFrame {
  const now = Date.now();
  const wave = Math.sin(tick * 0.45);
  const jitter = (seed: number, amp: number) =>
    Number((Math.sin(tick * 0.9 + seed) * amp).toFixed(2));

  const sensors: Record<string, SensorReading> = {};

  TELEMETRY_METRICS.forEach((def, idx) => {
    const base =
      overrides && overrides[def.id] !== undefined
        ? overrides[def.id]
        : preset.baseMetrics[def.id];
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
    if (def.id === "V_AC") delta = base <= 24 ? jitter(idx, 0.08) : jitter(idx, 1.3);
    else if (def.id === "I_RMS") delta = jitter(idx, Math.max(0.01, base * 0.025));
    else if (def.id === "P_ACT") delta = Math.round(wave * Math.max(0.2, base * 0.02));
    else if (def.id === "PF") delta = jitter(idx, 0.01);
    else if (def.id === "TEMP_INT") delta = jitter(idx, 0.5);
    else if (def.id === "RPM") delta = base > 0 ? Math.round(wave * 24) : 0;
    else if (def.id === "V_RIPPLE") delta = Math.round(jitter(idx, 4));
    else if (def.id === "I_LEAK") delta = jitter(idx, 0.1);
    else if (def.id === "BLE_LAT") delta = Math.round(jitter(idx, Math.max(4, base * 0.05)));
    else if (def.id === "FLICKER") delta = base > 0 ? Math.round(jitter(idx, 1)) : 0;
    else if (def.id === "BATT_PCT") delta = 0;
    else delta = jitter(idx, 0.15);

    const decimals = def.id === "PF" || def.id === "I_RMS" ? 2 : 1;
    const rawVal = Math.max(0, Number((base + delta).toFixed(decimals)));
    const val =
      def.id === "PF"
        ? Math.min(1, rawVal)
        : def.id === "BATT_PCT"
        ? Math.min(100, Math.round(rawVal))
        : rawVal;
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
    rawLog: `RX [${preset.id}] V=${sensors.V_AC?.value}V P=${sensors.P_ACT?.value}W LAT=${sensors.BLE_LAT?.value}ms FLICKER=${sensors.FLICKER?.value}%`,
  };
}

export function getPresetById(id: string): SimulatorPreset {
  const preset = SIMULATOR_PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error(`Unknown simulator preset: ${id}`);
  return preset;
}

let activeNativeBleDeviceId: string | null = null;

function isIosWebEnvironment(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

// Universal BLE Inspector: uses native CoreBluetooth / Android BLE in Capacitor apps,
// and Web Bluetooth in Chrome/Edge/Bluefy browsers.
export async function connectBleHardware(): Promise<HardwareConnectionResult> {
  // 1. Native iOS / Android Capacitor app path (real CoreBluetooth & Android BLE)
  try {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) {
      const { BleClient } = await import("@capacitor-community/bluetooth-le");
      await BleClient.initialize({ androidNeverForLocation: true });
      const start = performance.now();
      const device = await BleClient.requestDevice({
        optionalServices: [
          "0000180f-0000-1000-8000-00805f9b34fb",
          "0000180a-0000-1000-8000-00805f9b34fb",
          ...BLE_STANDARD_AND_IOT_SERVICES.slice(4),
        ],
      });
      await BleClient.connect(device.deviceId);
      activeNativeBleDeviceId = device.deviceId;

      const discoveredServices: string[] = [];
      let batteryPct: number | null = null;
      let manufacturer: string | undefined;
      let model: string | undefined;
      let firmware: string | undefined;
      let writableCount = 0;

      try {
        const services = await BleClient.getServices(device.deviceId);
        for (const svc of services) {
          discoveredServices.push(svc.uuid.length > 8 ? `0x${svc.uuid.slice(4, 8).toUpperCase()}` : svc.uuid);
          for (const ch of svc.characteristics) {
            if (ch.properties.write || ch.properties.writeWithoutResponse) {
              writableCount += 1;
            }
          }
        }
      } catch {
        // Optional service enumeration
      }

      try {
        const val = await BleClient.read(
          device.deviceId,
          "0000180f-0000-1000-8000-00805f9b34fb",
          "00002a19-0000-1000-8000-00805f9b34fb"
        );
        batteryPct = val.getUint8(0);
      } catch {
        // Battery service optional
      }

      try {
        const mfrVal = await BleClient.read(
          device.deviceId,
          "0000180a-0000-1000-8000-00805f9b34fb",
          "00002a29-0000-1000-8000-00805f9b34fb"
        );
        manufacturer = decodeUtf8(mfrVal);
      } catch {
        // Optional
      }

      try {
        const modelVal = await BleClient.read(
          device.deviceId,
          "0000180a-0000-1000-8000-00805f9b34fb",
          "00002a24-0000-1000-8000-00805f9b34fb"
        );
        model = decodeUtf8(modelVal);
      } catch {
        // Optional
      }

      try {
        const fwVal = await BleClient.read(
          device.deviceId,
          "0000180a-0000-1000-8000-00805f9b34fb",
          "00002a26-0000-1000-8000-00805f9b34fb"
        );
        firmware = decodeUtf8(fwVal);
      } catch {
        // Optional
      }

      const handshakeMs = Math.max(18, Math.round(performance.now() - start));
      const bleProfile: BleDeviceProfile = {
        name: device.name || "Bluetooth Device",
        id: device.deviceId,
        manufacturer,
        model,
        firmware,
        batteryPct,
        handshakeMs,
        services:
          discoveredServices.length > 0 ? discoveredServices : ["Native BLE GATT"],
        writableCharacteristics: writableCount,
        connectedAt: new Date().toISOString(),
      };

      return {
        ok: true,
        deviceName: bleProfile.name,
        protocol: `Native BLE GATT (${bleProfile.services.slice(0, 2).join(", ")})`,
        bleProfile,
      };
    }
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Native Bluetooth pairing cancelled.";
    return { ok: false, error: msg };
  }

  // 2. Browser Web Bluetooth path (Chrome / Edge / Android / Bluefy on iOS)
  if (typeof navigator === "undefined" || !("bluetooth" in navigator)) {
    if (isIosWebEnvironment()) {
      return {
        ok: false,
        error:
          "Apple Safari & iOS Home Screen web apps block Web Bluetooth. For live Bluetooth on iPhone/iPad, open scan2fix.anchit-tandon.com in the free Bluefy browser (App Store) or use the native signed iOS app — or test anytime with the Simulator.",
      };
    }
    return {
      ok: false,
      error:
        "Web Bluetooth is not supported in this browser. Use Chrome/Edge on Desktop or Android over HTTPS (or Bluefy on iPhone), or use the Live Simulator.",
    };
  }

  try {
    const nav = navigator as unknown as NavigatorWithHardware;
    if (!nav.bluetooth) {
      return { ok: false, error: "Web Bluetooth API unavailable." };
    }

    const start = performance.now();
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_STANDARD_AND_IOT_SERVICES,
    });
    const server = await device.gatt?.connect();
    if (!server) {
      return { ok: false, error: "Could not open GATT server on selected Bluetooth device." };
    }

    activeBleDevice = device;

    const discoveredServices: string[] = [];
    let batteryPct: number | null = null;
    let manufacturer: string | undefined;
    let model: string | undefined;
    let firmware: string | undefined;
    let writableCount = 0;

    // 1. Read real Battery Service (0x180F) if exposed
    try {
      const battSvc = await server.getPrimaryService("battery_service");
      discoveredServices.push("Battery (0x180F)");
      const battChar = await battSvc.getCharacteristic("battery_level");
      const val = await battChar.readValue();
      batteryPct = val.getUint8(0);
    } catch {
      // Not exposed on mains-powered devices
    }

    // 2. Read real Device Information Service (0x180A) if exposed
    try {
      const infoSvc = await server.getPrimaryService("device_information");
      discoveredServices.push("Device Info (0x180A)");
      try {
        const c = await infoSvc.getCharacteristic("manufacturer_name_string");
        manufacturer = decodeUtf8(await c.readValue());
      } catch {
        // Optional
      }
      try {
        const c = await infoSvc.getCharacteristic("model_number_string");
        model = decodeUtf8(await c.readValue());
      } catch {
        // Optional
      }
      try {
        const c = await infoSvc.getCharacteristic("firmware_revision_string");
        firmware = decodeUtf8(await c.readValue());
      } catch {
        // Optional
      }
    } catch {
      // Optional
    }

    // Discover known peripheral services without issuing control writes.
    for (const svcUuid of BLE_STANDARD_AND_IOT_SERVICES.slice(2)) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        discoveredServices.push(svcUuid.length > 8 ? `0x${svcUuid.slice(4, 8).toUpperCase()}` : svcUuid);
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties?.write || ch.properties?.writeWithoutResponse) {
            writableCount += 1;
          }
        }
      } catch {
        // Service not present on this device
      }
    }

    const handshakeMs = Math.max(18, Math.round(performance.now() - start));

    const bleProfile: BleDeviceProfile = {
      name: device.name || "Unnamed BLE Device",
      id: device.id,
      manufacturer,
      model,
      firmware,
      batteryPct,
      handshakeMs,
      services:
        discoveredServices.length > 0 ? discoveredServices : ["Generic GATT"],
      writableCharacteristics: writableCount,
      connectedAt: new Date().toISOString(),
    };

    return {
      ok: true,
      deviceName: bleProfile.name,
      protocol: `BLE GATT (${bleProfile.services.slice(0, 2).join(", ")})`,
      bleProfile,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bluetooth pairing cancelled.";
    return { ok: false, error: msg };
  }
}

export function disconnectBleHardware() {
  if (activeBleDevice?.gatt?.connected) activeBleDevice.gatt.disconnect();
  activeBleDevice = null;
  if (activeNativeBleDeviceId) {
    const deviceId = activeNativeBleDeviceId;
    activeNativeBleDeviceId = null;
    void import("@capacitor-community/bluetooth-le")
      .then(({ BleClient }) => BleClient.disconnect(deviceId))
      .catch(() => undefined);
  }
}

export async function connectSerialHardware(
  category: ApplianceCategory,
  onFrame: (readings: Record<string, SensorReading>) => void,
  onError: (message: string) => void
): Promise<HardwareConnectionResult> {
  if (typeof navigator === "undefined" || !("serial" in navigator)) {
    return {
      ok: false,
      error:
        "Web Serial is not supported in this browser. Use Chrome/Edge on Desktop over HTTPS, or switch to the Live Simulator.",
    };
  }

  try {
    const nav = navigator as unknown as NavigatorWithHardware;
    if (!nav.serial) {
      return { ok: false, error: "Web Serial API unavailable." };
    }
    await disconnectSerialHardware();
    const port = await nav.serial.requestPort();
    await port.open({ baudRate: 115200 });
    if (!port.readable) {
      await port.close();
      return {
        ok: false,
        error: "Serial port opened without a readable stream. Check the adapter and reconnect.",
      };
    }
    activeSerialPort = port;
    serialExpectedClose = false;
    activeSerialReadTask = readSerialTelemetry(port, category, onFrame, onError);
    return {
      ok: true,
      deviceName: "USB Serial Telemetry Adapter",
      protocol: "Web Serial, 115200 baud, JSON Lines telemetry",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "USB Serial port selection cancelled.";
    return { ok: false, error: msg };
  }
}

export async function disconnectSerialHardware() {
  const port = activeSerialPort;
  serialExpectedClose = true;
  activeSerialPort = null;
  if (activeSerialReader) await activeSerialReader.cancel();
  await activeSerialReadTask;
  activeSerialReadTask = null;
  if (port) await port.close();
}

// Built-in Microphone Acoustic / Hum / Whine Analyzer via Web Audio API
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
    let notes = "Smooth acoustic floor. No abnormal hum, rattle, or high-frequency LED/SMPS coil whine was detected.";

    if (peakHz >= 2500 && peakVal > 140) {
      verdict = "whine";
      anomalyScore = 68;
      notes = `High-frequency coil/driver whine detected around ${peakHz} Hz (common in dimmed LED drivers, SMPS transformers, or dry bearings).`;
    } else if (rmsDb >= 64) {
      verdict = "rattle";
      anomalyScore = 76;
      notes = `Elevated vibration/rattle level (${rmsDb} dB at ${peakHz} Hz). Inspect mounting pads, fan blades, or compressor mounts.`;
    } else if (peakHz >= 45 && peakHz <= 125 && rmsDb >= 54) {
      verdict = "hum";
      anomalyScore = 52;
      notes = `Strong 50/100 Hz mains/compressor hum (${rmsDb} dB). A technician should check the capacitor or transformer laminations.`;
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
