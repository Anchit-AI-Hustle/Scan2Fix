import { openDB, IDBPDatabase } from "idb";
import { ApplianceProfile, ScanSnapshot } from "../diagnostics/types";

const DB_NAME = "scan2fix-db";
const DB_VERSION = 1;

interface Scan2FixSchema {
  appliances: {
    key: string;
    value: ApplianceProfile;
  };
  snapshots: {
    key: string;
    value: ScanSnapshot;
  };
}

let dbPromise: Promise<IDBPDatabase<Scan2FixSchema>> | null = null;

function getDb() {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<Scan2FixSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("appliances")) {
          db.createObjectStore("appliances", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("snapshots")) {
          db.createObjectStore("snapshots", { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
}

export async function loadAppliances(): Promise<ApplianceProfile[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const list = await db.getAll("appliances");
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function saveAppliance(profile: ApplianceProfile): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.put("appliances", profile);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export async function deleteAppliance(id: string): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.delete("appliances", id);
  } catch {
    // Ignore
  }
}

export async function loadSnapshots(): Promise<ScanSnapshot[]> {
  try {
    const db = await getDb();
    if (!db) return [];
    const list = await db.getAll("snapshots");
    return list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function saveSnapshot(snapshot: ScanSnapshot): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.put("snapshots", snapshot);
  } catch {
    // Ignore
  }
}

export async function deleteSnapshot(id: string): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;
    await db.delete("snapshots", id);
  } catch {
    // Ignore
  }
}
