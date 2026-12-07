import {describe,it,expect,vi} from 'vitest';
import {parseInspectionEndpoints,verifyInspectionConnection} from '../vendor-inspection-target';
import {requireInspectionRole,verifyInspectionRole} from '../vendor-inspection-role';
import type {Prisma} from '@prisma/client';
import type {VendorCustomer} from '../vendor-customer-registry';
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const endpoint={customerId:'fixture',host:'127.0.0.1',port:5432,database:'fixture_db',user:'fixture_inspector'};
const raw={version:1,endpoints:[endpoint]};
const url='postgresql://fixture_inspector:fixture-only@127.0.0.1:5432/fixture_db?schema=public';
const observed={database:endpoint.database,username:endpoint.user,privileged:false,canWrite:false,outsideReadScope:false,completionReadable:true};
describe('vendor console commissioning contract',()=>{
 it('requires exactly one trusted endpoint per installation',()=>{expect(parseInspectionEndpoints(raw,[customer]).get(customer.id)).toEqual(endpoint);for(const endpoints of [[],[endpoint,endpoint],[{...endpoint,database:'other'}],[{...endpoint,customerId:'wrong'}],[{...endpoint,host:'bad host'}]])expect(()=>parseInspectionEndpoints({version:1,endpoints},[customer])).toThrow();});
 it('accepts only exact host, port, database and role and denies connection overrides',()=>{expect(verifyInspectionConnection(url,endpoint)).toBe(url);for(const other of [url.replace('127.0.0.1','localhost'),url.replace(':5432',':5433'),url.replace('/fixture_db?','/other?'),url.replace('fixture_inspector','wrong'),url+'&options=anything',url+'&schema=public',url.replace('schema=public','schema=private'),url+'#fragment'])expect(()=>verifyInspectionConnection(other,endpoint)).toThrow();});
 it('requires verified TLS for remote connections',()=>{const remote={...endpoint,host:'db.example.test'},dsn=url.replace('127.0.0.1',remote.host);expect(()=>verifyInspectionConnection(dsn,remote)).toThrow(/TLS/);expect(()=>verifyInspectionConnection(dsn+'&sslmode=require',remote)).toThrow(/TLS/);expect(verifyInspectionConnection(dsn+'&sslmode=verify-full',remote)).toContain('verify-full');});
 it('rejects elevated, writable, unrelated read and incomplete inspection access',()=>{expect(()=>requireInspectionRole(endpoint,observed)).not.toThrow();for(const other of [{...observed,privileged:true},{...observed,canWrite:true},{...observed,outsideReadScope:true},{...observed,completionReadable:false},{...observed,username:'other'},{...observed,database:'wrong'},undefined])expect(()=>requireInspectionRole(endpoint,other)).toThrow();});
 it('queries catalog permissions rather than trusting a claimed role name',async()=>{const query=vi.fn().mockResolvedValueOnce([observed]).mockResolvedValueOnce([{...observed,canWrite:true}]);const tx={$queryRaw:query} as unknown as Prisma.TransactionClient;await verifyInspectionRole(tx,endpoint);await expect(verifyInspectionRole(tx,endpoint)).rejects.toThrow(/least-privilege/);});
});
