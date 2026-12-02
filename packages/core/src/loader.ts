// Upgradeable BPF loader state, enough to show a program's upgrade authority
// from chain (SPEC.md section 11b). Bincode: u32 tag, then the variant.
//   Program     (tag 2): programdata address [4..36]
//   ProgramData (tag 3): slot u64 [4..12], Option<Pubkey> authority [12..45]

import { getAddressDecoder } from "@solana/kit";

export const BPF_UPGRADEABLE_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

const tag = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);

export function decodeProgramAccount(data: Uint8Array): string {
  if (data.length < 36 || tag(data) !== 2) throw new Error("not an upgradeable program account");
  return getAddressDecoder().decode(data.slice(4, 36));
}

export function decodeProgramDataHeader(data: Uint8Array): { slot: bigint; upgradeAuthority: string | null } {
  if (data.length < 45 || tag(data) !== 3) throw new Error("not a programdata account");
  const slot = new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(4, true);
  const upgradeAuthority = data[12] === 1 ? getAddressDecoder().decode(data.slice(13, 45)) : null;
  return { slot, upgradeAuthority };
}
