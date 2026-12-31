# Scan2Fix (`scan2fix.anchit-tandon.com`)

Universal, zero-cost, local-first diagnostic scanner, live electrical telemetry studio, and repair optimizer for **any electrical appliance or vehicle** — Air Conditioners, Refrigerators, TVs, Washing Machines, Microwaves, Water Heaters/Geysers, Inverters/UPS, Cars/EVs (OBD-II), and custom electrical devices.

Built with Next.js 15 (App Router static export), TypeScript, Tailwind CSS, Recharts, Lucide React, Web Bluetooth, Web Serial, Web Audio API, and IndexedDB.

## Features
- **Universal Appliance & Vehicle Coverage (9 Categories):** AC, Refrigerator, TV/Display, Washing Machine, Microwave, Water Heater/Geyser, Inverter/UPS, Car/EV (OBD-II), and Custom Electrical Devices.
- **6-Stage Universal Deep Scanner (`/scan`):** Runs transport handshake, 14-channel electrical & thermal telemetry sweep, earth-leakage safety envelope check, fault/blink/OBD decoder, acoustic hum analysis, and 8-subsystem health rubric.
- **Multi-Input Diagnostic Engine:**
  - **Web Bluetooth (BLE 4.0+):** Connects to BLE GATT UART smart power meters, ESP32/PZEM bridges, and BLE OBD-II ELM327 adapters.
  - **Web Serial (USB):** Connects to wired USB smart energy meters, ESP32/Tasmota bridges, and USB ELM327 adapters.
  - **Display Error Code & LED Blink Decoder:** Built-in database covering major Indian & global brands (Daikin, Voltas, LG, Samsung, Sony, Bosch, AO Smith, Luminous, Maruti, Hyundai, etc.) with INR repair cost ranges and high-voltage safety warnings.
  - **Acoustic / Vibration Hum Check:** Built-in Web Audio API microphone analyzer to spot 50/100 Hz transformer hum, coil whine, or mechanical rattle.
  - **Physics-Coupled Live Simulator:** 8 realistic scenarios across ACs, fridges, TVs, washers, geysers, inverters, and cars.
- **7 Native Routes:**
  - `/` — Command Center & Universal Appliance Selector
  - `/scan` — 6-Stage Universal Deep Scanner, Fault/Blink Decoder & 14-Channel Telemetry Table
  - `/systems` — 8-Subsystem Health Rubric & 60-Second Guided Safety Checklist
  - `/repairs` — Prioritized INR Repair Queue, DIY Steps & Guarded Fault Reset
  - `/live` — Real-Time Power/Voltage/Thermal Waveform Studio & CSV Logger
  - `/vault` — Local IndexedDB Appliance Vault, Scan History & Printable Summary
  - `/setup` — Browser Capability Checker, Hardware Probe Guide & Raw Command Terminal

## Local Development
```bash
npm install
npm run dev
```
Open `http://localhost:3000` (or `/scan/`).

## Zero-Cost Deployment to Cloudflare Pages (`scan2fix.anchit-tandon.com`)
1. Build static output (`out/`):
   ```bash
   npm run build
   ```
2. In **Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git**, select `Anchit-AI-Hustle/Scan2Fix`.
   - **Build command:** `npm run build`
   - **Build output directory:** `out`
3. Attach custom domain `scan2fix.anchit-tandon.com` under **Custom domains** (automatic HTTPS required for Web Bluetooth, Web Serial, and Microphone APIs).
