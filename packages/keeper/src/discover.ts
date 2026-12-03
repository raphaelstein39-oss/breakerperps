// Armed rules, read from chain: every Breaker-owned account of the rule's
// size, with the rule discriminator and status byte 1 (armed).

import { getBase58Decoder } from "@solana/kit";
import { decodeRule, RULE_DISCRIMINATOR, RULE_LEN, RULE_STATUS, type RuleAccount } from "../../core/src/accounts";
import { BREAKER_PROGRAM_ID } from "../../core/src/program-id";
import { getProgramAccounts, type Rpc } from "./rpc";

/** Offset of `status` in the rule account (packages/core/src/accounts.ts decodeRule). */
const STATUS_OFFSET = 117;

export interface ArmedRule {
  address: string;
  rule: RuleAccount;
}

export async function findArmedRules(rpc: Rpc): Promise<ArmedRule[]> {
  const b58 = getBase58Decoder();
  const accounts = await getProgramAccounts(rpc, BREAKER_PROGRAM_ID, [
    { dataSize: RULE_LEN },
    { memcmp: { offset: 0, bytes: b58.decode(RULE_DISCRIMINATOR), encoding: "base58" } },
    { memcmp: { offset: STATUS_OFFSET, bytes: b58.decode(new Uint8Array([RULE_STATUS.armed])), encoding: "base58" } },
  ]);
  const out: ArmedRule[] = [];
  for (const a of accounts) {
    let rule: RuleAccount;
    try {
      rule = decodeRule(a.account.data);
    } catch {
      continue;
    }
    if (rule.status === "armed") out.push({ address: a.pubkey, rule });
  }
  return out;
}
