import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parseDeploymentRecord } from "../src/deployment";
import { matchDumpedProgram } from "../src/dump-compare";
import { BREAKER_PROGRAM_ID } from "../src/program-id";
import { readFileSync } from "node:fs";

const valid = {
  commit: "8814d6d0c1a2b3c4d5e6f708192a3b4c5d6e7f80",
  sha256: "e6305de1bbb20e28" + "0".repeat(48),
  date: "2026-12-05",
  slot: 476_800_000,
};

describe("deployments/mainnet.json", () => {
  test("missing, zero bytes, whitespace and {} mean not deployed", () => {
    expect(parseDeploymentRecord(undefined)).toBeNull();
    expect(parseDeploymentRecord("")).toBeNull();
    expect(parseDeploymentRecord("  \n")).toBeNull();
    expect(parseDeploymentRecord("{}")).toBeNull();
  });

  test("partial or malformed records mean not deployed", () => {
    for (const drop of ["commit", "sha256", "date", "slot"] as const) {
      const partial: Record<string, unknown> = { ...valid };
      delete partial[drop];
      expect(parseDeploymentRecord(JSON.stringify(partial))).toBeNull();
    }
    expect(parseDeploymentRecord("{not json")).toBeNull();
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, sha256: "abc" }))).toBeNull();
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, commit: "xyz" }))).toBeNull();
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, slot: -1 }))).toBeNull();
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, slot: "476800000" }))).toBeNull();
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, date: "5 Dec" }))).toBeNull();
  });

  test("a complete record is read as is, hash in lower case", () => {
    expect(parseDeploymentRecord(JSON.stringify({ ...valid, sha256: valid.sha256.toUpperCase() }))).toEqual(valid);
  });

  // B5 (SPEC 11b, draft 60): the record may carry more fields; they are for people and scripts, and the app reads
  // program ID and upgrade authority from chain, so the parsed record stays the four fields.
  test("a record with more fields is read, and the parsed record keeps only the four", () => {
    const more = { ...valid, program_id: BREAKER_PROGRAM_ID, upgrade_authority: "88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar" };
    expect(parseDeploymentRecord(JSON.stringify(more))).toEqual(valid);
  });

  // B5 (SPEC 11b, draft 60; review\i2\REPORT-H38.md 1c): the repository's record names the program and its upgrade authority.
  test("deployments/mainnet.json records program_id and upgrade_authority", () => {
    const text = readFileSync(new URL("../../../deployments/mainnet.json", import.meta.url), "utf8");
    const raw = JSON.parse(text) as Record<string, unknown>;
    expect(raw.program_id).toBe(BREAKER_PROGRAM_ID);
    expect(raw.upgrade_authority).toBe("88zqz3Bi4J7Xwcc4djFCQBB8VBR6Kx5mm5g6hQ8Ki5ar");
    expect(parseDeploymentRecord(text)).not.toBeNull();
  });
});

describe("comparing a dumped program with the recorded hash", () => {
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  // An ELF can end in zero bytes (the default build ends in 15), so the
  // padding cannot simply be stripped.
  const program = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 9, 8, 7, 1, 0, 0, 0, 0, 0]);
  const padded = (extra: number) => {
    const out = new Uint8Array(program.length + extra);
    out.set(program);
    return out;
  };

  test("an exact dump matches", () => {
    expect(matchDumpedProgram(program, sha(program))).toEqual({ match: true, programLength: program.length, paddingBytes: 0 });
  });

  test("a dump padded with zeros matches at the program's length, even when the program ends in zeros", () => {
    expect(matchDumpedProgram(padded(4096), sha(program))).toEqual({ match: true, programLength: program.length, paddingBytes: 4096 });
  });

  test("a nonzero byte after the program, or a different program, does not match", () => {
    const tail = padded(8);
    tail[tail.length - 1] = 1;
    expect(matchDumpedProgram(tail, sha(program)).match).toBe(false);
    const other = padded(8);
    other[5] = 0x55;
    expect(matchDumpedProgram(other, sha(program)).match).toBe(false);
  });

  test("the recorded hash decides the program length, not the last nonzero byte", () => {
    // Stripping zeros would give 8 bytes; the deployed file has 13.
    expect(matchDumpedProgram(padded(16), sha(program)).programLength).toBe(program.length);
    expect(matchDumpedProgram(padded(16), sha(program.slice(0, 8)))).toEqual({ match: true, programLength: 8, paddingBytes: 21 });
  });
});
