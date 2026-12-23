/** Token do link enviado por e-mail (`#redefinir-senha=...`), ou null em qualquer outro endereço. */
export function readRecoveryToken(hash: string): string | null {
  return /^#redefinir-senha=(.+)$/.exec(hash)?.[1] ?? null;
}
