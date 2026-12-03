// Compares a program dumped from chain (`solana program dump`) with the
// SHA-256 recorded in deployments/mainnet.json. Node/Bun only (node:crypto);
// the web app does not import this file.
//
// The dump is the programdata account's data after its header, so it can be
// longer than the deployed file, padded with zeros up to the allocated length.
// An ELF can itself end in zero bytes, so the padding cannot be stripped. The
// dump matches if some prefix hashes to the recorded value and every byte
// after that prefix is zero.

import { createHash, type Hash } from "node:crypto";

export interface DumpMatch {
  match: boolean;
  programLength?: number;
  paddingBytes?: number;
}

export function matchDumpedProgram(dump: Uint8Array, sha256Hex: string): DumpMatch {
  const want = sha256Hex.toLowerCase();
  let end = dump.length;
  while (end > 0 && dump[end - 1] === 0) end--;
  // Candidate lengths: from the last nonzero byte to the full dump.
  const h: Hash = createHash("sha256").update(dump.subarray(0, end));
  const zero = new Uint8Array(1);
  for (let length = end; length <= dump.length; length++) {
    if (length > end) h.update(zero);
    if (h.copy().digest("hex") === want) return { match: true, programLength: length, paddingBytes: dump.length - length };
  }
  return { match: false };
}
