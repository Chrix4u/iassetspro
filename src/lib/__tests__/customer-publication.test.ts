import {describe,it,expect,vi} from 'vitest';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {parsePublicationPolicy,reviewPublication,executePublication,verifyPublishedCustomer,type PublicationOperations,type PublicationRecord} from '../customer-publication';
import {cloudflarePublicationOperations} from '../customer-cloudflare-publication';
const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
const raw={version:1,zoneId:'b'.repeat(32),zoneName:'example.test',originIPv4:'8.8.8.8',startupDigest:'c'.repeat(64),recoveryEvidenceDigest:'d'.repeat(64),approvalReference:'fixture-approval'};
const policy=parsePublicationPolicy(raw,plan,'example.test'),review=reviewPublication(plan,policy);
const created:PublicationRecord={id:'e'.repeat(32),...review.intended};
const healthy={installationId:'fixture',buildVersion:plan.allocation.release,status:'healthy',database:'healthy',cache:'healthy',firstAdminClosed:true,constantsReady:true};
function fixture(){
 const ops:PublicationOperations={zone:vi.fn(async()=>({id:policy.zoneId,name:policy.zoneName,status:'active'})),sslMode:vi.fn(async()=> 'strict'),records:vi.fn<()=>Promise<PublicationRecord[]>>().mockResolvedValueOnce([]).mockResolvedValue([created]),origin:vi.fn(async()=>healthy),create:vi.fn(async()=>created)};
 return ops;
}
describe('reviewed create-only publication',()=>{
 it('binds exact zone, customer, release, origin, startup and recovery evidence to digest',()=>{expect(review.intended).toMatchObject({name:'fixture.example.test',type:'A',proxied:true,ttl:1});expect(reviewPublication(plan,{...policy,recoveryEvidenceDigest:'a'.repeat(64)}).publicationDigest).not.toBe(review.publicationDigest);for(const x of [{...raw,zoneName:'other.test'},{...raw,zoneId:'invalid'},{...raw,originIPv4:'127.0.0.1'},{...raw,originIPv4:'10.0.0.1'},{...raw,originIPv4:'192.0.2.1'},{...raw,originIPv4:'169.254.169.254'},{...raw,startupDigest:'missing'},{...raw,extra:true}])expect(()=>parsePublicationPolicy(x,plan,'example.test')).toThrow();});
 it('preview reads provider and verified origin without mutation',async()=>{const ops=fixture();expect((await executePublication(plan,policy,'--preview',ops)).status).toBe('publication_review');expect(ops.create).not.toHaveBeenCalled();});
 it('rejects stale review, occupied hostname, wrong zone or non-strict TLS',async()=>{for(const change of [{zone:async()=>({id:policy.zoneId,name:'wrong.test',status:'active'})},{sslMode:async()=> 'full'},{records:async()=>[created]}]){const ops={...fixture(),...change};await expect(executePublication(plan,policy,'--apply',ops,review.publicationDigest)).rejects.toThrow();expect(ops.create).not.toHaveBeenCalled();}const ops=fixture();await expect(executePublication(plan,policy,'--apply',ops,'f'.repeat(64))).rejects.toThrow(/digest/);expect(ops.zone).not.toHaveBeenCalled();});
 it('refuses wrong customer on same build, stale build, failed health and open registration',async()=>{for(const change of [{installationId:'other'},{buildVersion:'f'.repeat(40)},{database:'unhealthy'},{cache:'degraded'},{firstAdminClosed:false},{constantsReady:false}]){const ops={...fixture(),origin:async()=>({...healthy,...change})};await expect(executePublication(plan,policy,'--apply',ops,review.publicationDigest)).rejects.toThrow(/origin HTTPS/);expect(ops.create).not.toHaveBeenCalled();}});
 it('creates one proxied record and verifies exact provider readback',async()=>{const ops=fixture();expect(await executePublication(plan,policy,'--apply',ops,review.publicationDigest)).toMatchObject({status:'proxied_dns_created',recordId:created.id});expect(ops.create).toHaveBeenCalledExactlyOnceWith(review.intended);expect(ops.records).toHaveBeenCalledTimes(2);});
 it('never retries an ambiguous write or differing readback',async()=>{const lost=fixture();vi.mocked(lost.create).mockRejectedValue(new Error('fixture'));await expect(executePublication(plan,policy,'--apply',lost,review.publicationDigest)).rejects.toThrow(/do not retry/);expect(lost.create).toHaveBeenCalledOnce();const mismatch=fixture();vi.mocked(mismatch.records).mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce([{...created,id:'f'.repeat(32)}]);await expect(executePublication(plan,policy,'--apply',mismatch,review.publicationDigest)).rejects.toThrow(/readback differs/);expect(mismatch.create).toHaveBeenCalledOnce();});
});
describe('Cloudflare provider transport (mocked, no network)',()=>{
 it('uses fixed HTTPS API, exact zone and name, disables redirects, sends only intended create',async()=>{
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({success:true,result:{id:policy.zoneId,name:policy.zoneName,status:'active'}})).mockResolvedValueOnce(Response.json({success:true,result:{id:'ssl',value:'strict'}})).mockResolvedValueOnce(Response.json({success:true,result:[],result_info:{total_count:0}})).mockResolvedValueOnce(Response.json({success:true,result:created})).mockResolvedValueOnce(Response.json({success:true,result:[created],result_info:{total_count:1}}));
  const origin=vi.fn(async()=>healthy),ops=cloudflarePublicationOperations(policy,plan.allocation.hostname,'fixture-only-token-not-real',fetcher,origin);
  expect((await executePublication(plan,policy,'--apply',ops,review.publicationDigest)).status).toBe('proxied_dns_created');
  for(const [url,init] of fetcher.mock.calls){expect(String(url)).toContain('https://api.cloudflare.com/client/v4/zones/'+policy.zoneId);expect(init?.redirect).toBe('error');}
  expect(String(fetcher.mock.calls[2][0])).toContain('name.exact=fixture.example.test');
  expect(fetcher.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(1);
  expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual(review.intended);
  expect(origin).toHaveBeenCalledExactlyOnceWith(policy.originIPv4,plan.allocation.hostname);
 });
 it('fails closed on incomplete inventory and provider errors',async()=>{const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({success:true,result:[],result_info:{total_count:1}})).mockResolvedValueOnce(Response.json({success:false,result:null}));const ops=cloudflarePublicationOperations(policy,plan.allocation.hostname,'fixture-only-token-not-real',fetcher,async()=>healthy);await expect(ops.records()).rejects.toThrow(/inventory/);await expect(ops.zone()).rejects.toThrow(/unavailable/);});
});

describe('public HTTPS acceptance',()=>{
 it('verifies both direct origin and public route without mutation',async()=>{const ops=fixture();vi.mocked(ops.records).mockReset().mockResolvedValue([created]);const edge=vi.fn(async()=>healthy);expect((await verifyPublishedCustomer(plan,policy,ops,edge,review.publicationDigest)).status).toBe('public_https_verified');expect(edge).toHaveBeenCalledOnce();expect(ops.create).not.toHaveBeenCalled();});
 it('does not certify DNS alone or a wrong customer on the public edge',async()=>{const ops=fixture();vi.mocked(ops.records).mockReset().mockResolvedValue([created]);await expect(verifyPublishedCustomer(plan,policy,ops,async()=>({...healthy,installationId:'other'}),review.publicationDigest)).rejects.toThrow(/readiness differs/);expect(ops.create).not.toHaveBeenCalled();});
});
