import {describe,expect,it} from 'vitest';
import {parseBootstrapTarget,verifyBootstrapConnection,requireEmptyBootstrapTarget} from '../customer-database-bootstrap';
const target=parseBootstrapTarget({database:'iassetspro_customer_fixture',owner:'iassetspro_customer_fixture',host:'127.0.0.1',port:5432,release:'a'.repeat(40)});
const url='postgresql://iassetspro_customer_fixture:fixture-only@127.0.0.1:5432/iassetspro_customer_fixture?schema=public';
const observed={database:target.database,currentUser:target.owner,databaseOwner:target.owner,privileged:false,objects:0,otherSessions:0};
describe('customer bootstrap safety boundary',()=>{
 it('accepts a matching dedicated database and computes stable review digest',()=>{expect(()=>verifyBootstrapConnection(target,url)).not.toThrow();expect(requireEmptyBootstrapTarget(target,observed)).toMatch(/^[a-f0-9]{64}$/);expect(requireEmptyBootstrapTarget(target,observed)).toBe(requireEmptyBootstrapTarget(target,{...observed}));});
 it('rejects mismatched endpoint, role, database, and connection overrides',()=>{for(const other of [url.replace('127.0.0.1','localhost'),url.replace(':5432',':5433'),url.replace('/iassetspro_customer_fixture?','/existing?'),url.replace('//iassetspro_customer_fixture:','//other:'),url+'&options=anything',url+'#fragment',url.replace('schema=public','schema=other')])expect(()=>verifyBootstrapConnection(target,other)).toThrow();});
 it('rejects an existing production name and non-dedicated owner',()=>{expect(()=>verifyBootstrapConnection({...target,database:'iassetspro'},url.replace('/iassetspro_customer_fixture?','/iassetspro?'))).toThrow(/dedicated/);expect(()=>verifyBootstrapConnection({...target,owner:'other'},url.replace('//iassetspro_customer_fixture:','//other:'))).toThrow(/dedicated/);});
 it('refuses nonempty, shared, privileged and mismatched databases',()=>{for(const o of [{...observed,objects:1},{...observed,otherSessions:1},{...observed,privileged:true},{...observed,databaseOwner:'other'},{...observed,currentUser:'other'}])expect(()=>requireEmptyBootstrapTarget(target,o)).toThrow();});
 it('rejects invalid manifests and isolates the fixture exception',()=>{expect(()=>parseBootstrapTarget({...target,extra:true})).toThrow();expect(()=>parseBootstrapTarget({...target,release:'main'})).toThrow();expect(()=>verifyBootstrapConnection(target,url,true)).toThrow();});
});
