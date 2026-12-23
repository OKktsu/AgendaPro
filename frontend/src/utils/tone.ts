export const TONE_COUNT = 8;

/** Classe de cor de um profissional, pela posição na lista da equipe. */
export function toneByIndex(index: number): string {
  return index < 0 ? 'tone-neutral' : `tone-${index % TONE_COUNT}`;
}

/** Classe de cor estável para um texto, como o nome de um cliente. */
export function toneByText(text: string): string {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return `tone-${hash % TONE_COUNT}`;
}

/** Iniciais para avatares: "Ana Souza" -> "AS". */
export function getInitials(name?: string): string {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
