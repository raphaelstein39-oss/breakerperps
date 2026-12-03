// Compares a program dumped from chain with the hash in deployments/mainnet.json.
//
//   solana program dump FSsNu7qNaWPr3C3SwdQKNGzhxpv4gxW61KGUok8KbHro /tmp/breaker-mainnet.so -u <rpc>
//   bun run scripts/compare-deployed.ts /tmp/breaker-mainnet.so deployments/mainnet.json
//
// Exit 0 on a match, 1 on a mismatch, 2 on bad input. See docs/DEPLOY.md.

import { readFileSync } from "node:fs";
import { parseDeploymentRecord } from "../packages/core/src/deployment";
import { matchDumpedProgram } from "../packages/core/src/dump-compare";

const [dumpPath, recordPath] = process.argv.slice(2);
if (!dumpPath || !recordPath) {
  console.error("usage: bun run scripts/compare-deployed.ts <dumped.so> <deployments/mainnet.json>");
  process.exit(2);
}
const record = parseDeploymentRecord(readFileSync(recordPath, "utf8"));
if (!record) {
  console.error(`${recordPath} is missing fields (commit, sha256, date, slot)`);
  process.exit(2);
}
const dump = new Uint8Array(readFileSync(dumpPath));
const r = matchDumpedProgram(dump, record.sha256);
if (r.match) {
  console.log(`MATCH: the first ${r.programLength} bytes hash to ${record.sha256} (commit ${record.commit}); the remaining ${r.paddingBytes} bytes are zero padding`);
  process.exit(0);
}
console.log(`MISMATCH: no prefix of the ${dump.length}-byte dump followed only by zeros hashes to ${record.sha256}`);
process.exit(1);
