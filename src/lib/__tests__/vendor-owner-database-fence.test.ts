import {describe,it,expect,vi} from 'vitest';
import type {PrismaClient} from '@prisma/client';
import {assertOwnerDatabaseFence,requireOwnerDatabaseFence} from '../vendor-owner-database-fence';
const good={database:'fixture_db',username:'worker',restricted:true,otherLogins:0,otherSessions:0};
describe('independent owner mutation fence observation',()=>{
 it('requires an exact dedicated role and no other admission or sessions',()=>{
  expect(()=>requireOwnerDatabaseFence(good,good.database,good.username)).not.toThrow();
  for(const bad of [{...good,otherLogins:1},{...good,otherSessions:1},{...good,restricted:false},{...good,username:'app'},{...good,database:'other'},undefined])expect(()=>requireOwnerDatabaseFence(bad,good.database,good.username)).toThrow();
 });
 it('checks a single database observation without altering admission',async()=>{
  const query=vi.fn().mockResolvedValue([good]);const db={$queryRaw:query} as unknown as PrismaClient;
  await expect(assertOwnerDatabaseFence(db,good.database,good.username)).resolves.toBeUndefined();expect(query).toHaveBeenCalledOnce();
  query.mockResolvedValue([good,good]);await expect(assertOwnerDatabaseFence(db,good.database,good.username)).rejects.toThrow();
 });
});
