import type { CapacitorConfig } from "@capacitor/cli";

const appUrl = new URL(
  process.env.SCAN2FIX_APP_URL || "https://scan2fix.anchit-tandon.com"
);
if (appUrl.protocol !== "https:") {
  throw new Error("SCAN2FIX_APP_URL must use HTTPS.");
}

const config: CapacitorConfig = {
  appId: "com.anchitai.scan2fix",
  appName: "Scan2Fix",
  webDir: "public/native",
  server: {
    url: appUrl.origin,
    cleartext: false,
    allowNavigation: [appUrl.hostname],
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
