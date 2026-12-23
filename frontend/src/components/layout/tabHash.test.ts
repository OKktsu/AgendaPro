import { describe, expect, it } from 'vitest';
import { tabFromHash, tabToHash } from './tabHash.js';

describe('tabHash', () => {
  it.each(['agenda', 'customers', 'services', 'team', 'history'] as const)(
    'recupera a tela %s pelo endereço',
    (tab) => {
      expect(tabFromHash(tabToHash(tab))).toBe(tab);
    },
  );

  it('abre a agenda em endereços desconhecidos, inclusive o link de senha', () => {
    expect(tabFromHash('')).toBe('agenda');
    expect(tabFromHash('#redefinir-senha=abc')).toBe('agenda');
  });
});
