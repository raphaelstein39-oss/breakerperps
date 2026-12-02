// Anchor-style discriminators: the first 8 bytes of sha256(name).
export async function discriminator(name: string): Promise<Uint8Array> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
  return new Uint8Array(hash).slice(0, 8);
}
