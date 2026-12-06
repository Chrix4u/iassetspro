import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getSession: session, isAdmin: (s: { roles: string[] }) => s.roles.includes('admin') }));
vi.mock('@/lib/db', () => { throw new Error('Retired bootstrap must never load the database'); });
import { POST } from '../route';
const request = () => new NextRequest('http://localhost/api/modules/ensure-repairs', { method: 'POST' });
describe('retired Repairs license bootstrap', () => {
  beforeEach(() => vi.resetAllMocks());
  it('rejects anonymous requests', async () => { session.mockReturnValue(null); expect((await POST(request())).status).toBe(401); });
  it('rejects ordinary operators', async () => { session.mockReturnValue({ roles: ['operator'] }); expect((await POST(request())).status).toBe(403); });
  it('cannot grant or activate licenses even for an admin', async () => { session.mockReturnValue({ roles: ['admin'] }); const response = await POST(request()); expect(response.status).toBe(410); expect((await response.json()).success).toBe(false); });
});
