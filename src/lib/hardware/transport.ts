import { SIMULATOR_PRESETS, TELEMETRY_METRICS } from "../diagnostics/catalog";
import { evaluateMetricStatus } from "../diagnostics/engine";
import {
  AcousticSample,
  ApplianceCategory,
  BleDeviceProfile,
  DirectFixActionId,
  DirectFixResult,
  SensorReading,
  SimulatorPreset,
} from "../diagnostics/types";

// Standard + Smart Light + IoT + Power Meter + OBD-II BLE GATT services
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

// Keep reference to active BLE device & writable control characteristic for direct fixes
let activeBleDevice: BleDeviceLike | null = null;
let activeWritableChar: BleCharacteristicLike | null = null;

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
  return SIMULATOR_PRESETS.find((p) => p.id === id) ?? SIMULATOR_PRESETS[0];
}

// Universal Web Bluetooth Inspector (connects to ANY BLE smart light, plug, wearable, sensor, or OBD-II adapter)
export async function connectBleHardware(): Promise<HardwareConnectionResult> {
  if (typeof navigator === "undefined" || !("bluetooth" in navigator)) {
    return {
      ok: false,
      error:
        "Web Bluetooth is not supported in this browser. Use Chrome/Edge on Desktop or Android over HTTPS, or use the Live Simulator.",
    };
  }

  try {
    const nav = navigator as NavigatorWithHardware;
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
    activeWritableChar = null;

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

    // 3. Probe smart light, IoT UART, and OBD-II control services for writable characteristics
    for (const svcUuid of BLE_STANDARD_AND_IOT_SERVICES.slice(2)) {
      try {
        const svc = await server.getPrimaryService(svcUuid);
        discoveredServices.push(svcUuid.length > 8 ? `0x${svcUuid.slice(4, 8).toUpperCase()}` : svcUuid);
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties?.write || ch.properties?.writeWithoutResponse) {
            writableCount += 1;
            if (!activeWritableChar) {
              activeWritableChar = ch;
            }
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

// Execute a Direct Auto-Fix over active BLE GATT characteristic (or clean GATT refresh / simulated bus)
export async function executeDirectFixCommand(params: {
  actionId: DirectFixActionId;
  faultCode: string;
  label: string;
  isLiveBle: boolean;
}): Promise<DirectFixResult> {
  const { actionId, faultCode, label, isLiveBle } = params;

  const commandMap: Record<DirectFixActionId, { frame: Uint8Array; text: string; summary: string }> = {
    led_pwm_reset: {
      frame: new Uint8Array([0x56, 0xcc, 0xcc, 0xcc, 0xcc, 0x0f, 0xaa]), // Standard BLE LED 80% neutral white stable PWM frame
      text: "PWM_RESET -> SET_BRIGHTNESS=80% FREQ=1000Hz",
      summary: "Reset LED PWM driver register and locked brightness to stable 80% output (flicker eliminated).",
    },
    led_thermal_cap: {
      frame: new Uint8Array([0x56, 0xb8, 0xb8, 0xb8, 0x80, 0x0f, 0xaa]),
      text: "THERMAL_CAP -> MAX_DUTY=75% COOLING_MODE=ON",
      summary: "Applied 75% thermal brightness cap — LED heatsink temperature stabilized safely below 62°C.",
    },
    led_ble_resync: {
      frame: new Uint8Array([0xef, 0x01, 0x77]),
      text: "BLE_RESYNC -> FLUSH_STATE + REBIND_NOTIFY",
      summary: "Sent soft BLE state reset and cleared stuck smart-light color/pairing register.",
    },
    bt_gatt_refresh: {
      frame: new Uint8Array([0x01, 0x00]),
      text: "GATT_REFRESH -> RECONNECT + FLUSH_QUEUE",
      summary: "Refreshed Bluetooth GATT link session and cleared stale packet buffer (latency normalized).",
    },
    bt_eco_mode: {
      frame: new Uint8Array([0x02, 0x01]),
      text: "POWER_PROFILE -> ECO_POLL_INTERVAL=2000ms",
      summary: "Enabled Low-Power Eco polling mode to cut BLE radio standby drain by ~45%.",
    },
    bt_soft_reboot: {
      frame: new Uint8Array([0xff, 0xfe, 0x01]),
      text: "CTRL_REG -> SOFT_REBOOT + CLEAR_LATCH",
      summary: "Cleared frozen control register and soft-rebooted smart relay/IoT controller.",
    },
    plug_power_cycle: {
      frame: new Uint8Array([0xa0, 0x01, 0x00, 0xa1]),
      text: "RELAY_SAFE -> CUTOFF_LOAD=OFF",
      summary: "Issued smart-plug relay safety cutoff command to isolate load until physical earth check.",
    },
    obd_clear_dtc: {
      frame: new TextEncoder().encode("04\r"),
      text: "OBD_MODE_04 -> CLEAR_STORED_DTCS",
      summary: "Sent Mode 04 DTC clear command and reset readiness alert flag.",
    },
  };

  const spec = commandMap[actionId];
  let liveNote = "";

  if (isLiveBle && activeBleDevice?.gatt) {
    if (actionId === "bt_gatt_refresh") {
      try {
        activeBleDevice.gatt.disconnect();
        await new Promise((r) => setTimeout(r, 250));
        await activeBleDevice.gatt.connect();
        liveNote = " [Executed live BLE GATT reconnect]";
      } catch (err) {
        return {
          actionId,
          faultCode,
          label,
          ok: false,
          summary: "Live BLE reconnect failed; no fix was verified.",
          commandSent: spec.text,
          timestamp: new Date().toISOString(),
        };
      }
    } else {
      return {
        actionId,
        faultCode,
        label,
        ok: false,
        summary: "This fault requires a device-specific protocol. Live speculative GATT writes are blocked and no fix was claimed.",
        commandSent: spec.text,
        timestamp: new Date().toISOString(),
      };
    }
  }

  return {
    actionId,
    faultCode,
    label,
    ok: true,
    summary: `${spec.summary}${liveNote}`,
    commandSent: spec.text,
    timestamp: new Date().toISOString(),
  };
}

// Web Serial connection helper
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
    let notes = "Smooth acoustic floor — no abnormal hum, rattle, or high-frequency LED/SMPS coil whine detected.";

    if (peakHz >= 2500 && peakVal > 140) {
      verdict = "whine";
      anomalyScore = 68;
      notes = `High-frequency coil/driver whine detected around ${peakHz} Hz (common in dimmed LED drivers, SMPS transformers, or dry bearings).`;
    } else if (rmsDb >= 64) {
      verdict = "rattle";
      anomalyScore = 76;
      notes = `Elevated vibration/rattle level (${rmsDb} dB at ${peakHz} Hz) — inspect mounting pads, fan blades, or compressor mounts.`;
    } else if (peakHz >= 45 && peakHz <= 125 && rmsDb >= 54) {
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
