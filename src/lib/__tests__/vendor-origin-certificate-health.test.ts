import {describe,it,expect,vi} from 'vitest';
import {validateOriginIPv4,inspectOriginCertificates} from '../vendor-origin-certificate-health';
import {IASSETSPRO_PUBLIC_HOSTS,type probePublicCertificateAtAddress} from '../vendor-public-certificate-health';
const now=new Date('2026-12-11T00:00:00.000Z'),ip='8.8.8.8',fp=Array(32).fill('AB').join(':');
const leaf=(hostname:string,days:number)=>({hostname,validFrom:'2026-12-01T00:00:00.000Z',validUntil:new Date(now.getTime()+days*86400000).toISOString(),fingerprint256:fp});
describe('direct origin certificate monitor',()=>{
 it('requires explicit public unicast IPv4 without hostname, port, or reserved addresses',()=>{
  expect(validateOriginIPv4(ip)).toBe(ip);
  for(const v of [null,[],{},'example.com','8.8.8.8:443','::1','127.0.0.1','10.1.1.1','172.16.0.1','192.168.0.1','169.254.1.2','100.64.0.1','224.0.0.1','0.0.0.0','192.0.2.1','198.51.100.1','203.0.113.1','198.18.0.1','240.0.0.1'])expect(()=>validateOriginIPv4(v)).toThrow();
 });
 it('probes only the three approved names at the same exact origin address',async()=>{
  const probe=vi.fn<typeof probePublicCertificateAtAddress>(async h=>leaf(h,45));
  const report=await inspectOriginCertificates(ip,probe,now);
  expect(probe.mock.calls).toEqual(IASSETSPRO_PUBLIC_HOSTS.map(h=>[h,ip]));
  expect(report).toMatchObject({status:'healthy',scope:'direct_origin_tls_leaf_only',trustedOriginConnections:3,publicEdgeVerified:false,applicationRoutingVerified:false,renewalPerformed:false});
 });
 it('reports approaching renewal, hostname mismatch and transport failure independently',async()=>{
  const report=await inspectOriginCertificates(ip,async h=>{
   if(h===IASSETSPRO_PUBLIC_HOSTS[0])return leaf(h,7);
   if(h===IASSETSPRO_PUBLIC_HOSTS[1])return leaf('incorrect.example',45);
   throw new Error('private network detail');
  },now);
  expect(report.status).toBe('attention_required');expect(report.trustedOriginConnections).toBe(1);expect(report.targets.map(t=>t.status)).toEqual(['critical','unavailable','unavailable']);expect(JSON.stringify(report)).not.toContain('private network detail');
 });
 it('rejects invalid input before any network probe',async()=>{
  const probe=vi.fn<typeof probePublicCertificateAtAddress>();
  await expect(inspectOriginCertificates('localhost',probe,now)).rejects.toThrow();await expect(inspectOriginCertificates(ip,probe,new Date(NaN))).rejects.toThrow();expect(probe).not.toHaveBeenCalled();
 });
});
