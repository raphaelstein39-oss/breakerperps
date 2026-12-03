// deployments/mainnet.json (SPEC.md section 11b): the owner records commit,
// SHA-256 of the deployed program file, date and slot at deploy time. The app
// reads it at build time. Missing, empty or incomplete means not deployed.

export interface DeploymentRecord {
  commit: string;
  sha256: string;
  date: string;
  slot: number;
}

export function parseDeploymentRecord(text: string | undefined): DeploymentRecord | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const { commit, sha256, date, slot } = r;
  if (typeof commit !== "string" || !/^[0-9a-f]{7,40}$/.test(commit)) return null;
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(sha256)) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  if (typeof slot !== "number" || !Number.isSafeInteger(slot) || slot <= 0) return null;
  return { commit, sha256: sha256.toLowerCase(), date, slot };
}
