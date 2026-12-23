import { randomUUID } from 'node:crypto';
import type { AuditLog } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { signJwt } from '../auth/jwt.js';
import { changedFields, listAuditLogs } from './audit-log.js';

const organizationId = randomUUID();
const secret = 'audit-test-secret';
const headers = (role: 'OWNER' | 'STAFF') => ({
  authorization: `Bearer ${signJwt({ id: randomUUID(), name: 'Lab', email: 'lab@example.test', organizationId, role }, secret)}`,
});

describe('histórico de alterações', () => {
  it('registra somente os campos que mudaram, com valor anterior e novo', () => {
    expect(
      changedFields({ name: 'Corte', priceInCents: 5000 }, { name: 'Corte', priceInCents: 6000 }, [
        'name',
        'priceInCents',
      ]),
    ).toEqual([{ field: 'priceInCents', from: 5000, to: 6000 }]);
  });

  it('informa o cursor somente quando há mais registros', async () => {
    const rows = [randomUUID(), randomUUID(), randomUUID()].map((id) => ({ id }) as AuditLog);
    const findMany = vi.fn().mockResolvedValue(rows);
    const page = await listAuditLogs(organizationId, { limit: 2 }, { auditLog: { findMany } });
    expect(page).toEqual({ entries: rows.slice(0, 2), nextCursor: rows[1].id });
    findMany.mockResolvedValue(rows.slice(2));
    const last = await listAuditLogs(
      organizationId,
      { limit: 2, cursor: rows[1].id },
      { auditLog: { findMany } },
    );
    expect(last.nextCursor).toBeNull();
    expect(findMany.mock.calls[1][0]).toMatchObject({
      where: { organizationId },
      cursor: { id: rows[1].id },
      skip: 1,
    });
  });

  it('é restrito ao proprietário e ignora empresa enviada na consulta', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const app = buildApp({ jwtSecret: secret, auditLogDatabase: { auditLog: { findMany } } });
    try {
      const staff = await app.inject({ url: '/audit-logs', headers: headers('STAFF') });
      expect(staff.statusCode).toBe(403);
      expect((await app.inject({ url: '/audit-logs' })).statusCode).toBe(401);
      expect(findMany).not.toHaveBeenCalled();
      const invalid = await app.inject({
        url: '/audit-logs?entity=USER',
        headers: headers('OWNER'),
      });
      expect(invalid.statusCode).toBe(400);
      const owner = await app.inject({
        url: `/audit-logs?organizationId=${randomUUID()}`,
        headers: headers('OWNER'),
      });
      expect(owner.statusCode).toBe(200);
      expect(findMany.mock.calls[0][0].where).toEqual({ organizationId });
    } finally {
      await app.close();
    }
  });
});
