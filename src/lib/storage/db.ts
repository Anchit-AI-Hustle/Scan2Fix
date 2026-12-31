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
  const db = await getDb();
  if (!db) return [];
  const list = await db.getAll("appliances");
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveAppliance(profile: ApplianceProfile): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("IndexedDB is unavailable in this browser.");
  await db.put("appliances", profile);
}

export async function deleteAppliance(id: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("IndexedDB is unavailable in this browser.");
  await db.delete("appliances", id);
}

export async function loadSnapshots(): Promise<ScanSnapshot[]> {
  const db = await getDb();
  if (!db) return [];
  const list = await db.getAll("snapshots");
  return list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function saveSnapshot(snapshot: ScanSnapshot): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("IndexedDB is unavailable in this browser.");
  await db.put("snapshots", snapshot);
}

export async function deleteSnapshot(id: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("IndexedDB is unavailable in this browser.");
  await db.delete("snapshots", id);
}
