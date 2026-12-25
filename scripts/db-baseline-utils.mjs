import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ZERO_SNAPSHOT_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Drizzle v7 names snapshots by the journal entry's numeric index, not tag.
 * Example: idx 0 -> 0000_snapshot.json.
 */
export function snapshotPathForEntry(metaDir, entry) {
  if (!Number.isInteger(entry?.idx) || entry.idx < 0) {
    throw new Error(`Invalid migration journal index: ${entry?.idx}`);
  }
  return join(metaDir, `${String(entry.idx).padStart(4, "0")}_snapshot.json`);
}

/**
 * Load and validate the complete ordered snapshot chain before any baseline
 * database writes are considered. Each snapshot must match the journal
 * dialect/version and link to the previous snapshot via prevId.
 */
export function loadJournalSnapshots(metaDir, journal) {
  if (!Array.isArray(journal?.entries) || journal.entries.length === 0) {
    throw new Error("The migration journal is empty; nothing to baseline.");
  }

  let previousId = ZERO_SNAPSHOT_ID;
  const snapshots = [];

  for (let index = 0; index < journal.entries.length; index += 1) {
    const entry = journal.entries[index];

    if (entry.idx !== index) {
      throw new Error(
        `Invalid migration journal order: expected idx ${index}, received ${entry.idx}.`,
      );
    }
    if (typeof entry.tag !== "string" || !/^[a-zA-Z0-9_-]+$/.test(entry.tag)) {
      throw new Error(`Invalid migration tag at journal index ${index}.`);
    }

    const snapshotPath = snapshotPathForEntry(metaDir, entry);
    if (!existsSync(snapshotPath)) {
      throw new Error(
        `Missing snapshot for ${entry.tag} at ${snapshotPath}.`,
      );
    }

    let snapshot;
    try {
      snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
    } catch (error) {
      throw new Error(
        `Invalid snapshot JSON for ${entry.tag}: ${error.message}`,
      );
    }

    if (snapshot.dialect !== journal.dialect) {
      throw new Error(
        `Snapshot dialect mismatch for ${entry.tag}: expected ${journal.dialect}, received ${snapshot.dialect}.`,
      );
    }
    if (String(snapshot.version) !== String(journal.version)) {
      throw new Error(
        `Snapshot version mismatch for ${entry.tag}: expected ${journal.version}, received ${snapshot.version}.`,
      );
    }
    if (typeof snapshot.id !== "string" || snapshot.prevId !== previousId) {
      throw new Error(
        `Snapshot chain mismatch for ${entry.tag}: expected prevId ${previousId}.`,
      );
    }

    snapshots.push(snapshot);
    previousId = snapshot.id;
  }

  return snapshots;
}
