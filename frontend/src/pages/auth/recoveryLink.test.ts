import { describe, expect, it } from 'vitest';
import { readRecoveryToken } from './recoveryLink.js';

describe('link de recuperação de senha', () => {
  it('lê o token do endereço', () => {
    expect(readRecoveryToken('#redefinir-senha=id.123.ab_c-d')).toBe('id.123.ab_c-d');
  });

  it('ignora endereços sem token', () => {
    for (const hash of ['', '#', '#redefinir-senha=', '#outro=redefinir-senha=x'])
      expect(readRecoveryToken(hash)).toBeNull();
  });
});
