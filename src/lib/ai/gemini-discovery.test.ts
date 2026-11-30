import {describe,expect,it} from 'vitest';
import {geminiDiscoveryError} from './gemini-discovery';
describe('Gemini discovery error safety',()=>{
 it('explains invalid credentials without echoing upstream messages',()=>{
  const result=geminiDiscoveryError(400,{error:{message:'secret-fixture',details:[{reason:'API_KEY_INVALID'}]}});
  expect(result.message).toContain('invalid or expired');expect(result.message).not.toContain('secret-fixture');
 });
 it('distinguishes prerequisites, restrictions, and temporary errors',()=>{
  expect(geminiDiscoveryError(400,{error:{status:'FAILED_PRECONDITION'}}).message).toContain('free-tier eligibility');
  expect(geminiDiscoveryError(403,{}).message).toContain('key restrictions');
  expect(geminiDiscoveryError(429,{}).status).toBe(429);
  expect(geminiDiscoveryError(503,{}).status).toBe(502);
 });
 it('distinguishes explicit regional precondition without revealing upstream text',()=>{const x=geminiDiscoveryError(400,{error:{status:'FAILED_PRECONDITION',message:'User location not supported, private-fixture'}});expect(x.message).toContain('location eligibility');expect(x.message).not.toContain('private-fixture');expect(geminiDiscoveryError(403,{error:{status:'FAILED_PRECONDITION',message:'Unsupported region'}}).message).toContain('location eligibility');});
 it('distinguishes free tier rejection and inaccessible model without echoing upstream text',()=>{expect(geminiDiscoveryError(403,{error:{message:'The Gemini API free tier is not available for this project: secret-fixture'}}).message).toContain('not eligible for the free tier');expect(geminiDiscoveryError(404,{}).message).toContain('not available to this project');expect(geminiDiscoveryError(403,{error:{message:'free tier unavailable secret-fixture'}}).message).not.toContain('secret-fixture');});
 it('never relays unknown provider text',()=>{
  expect(geminiDiscoveryError(400,{error:{message:'private-fixture'}}).message).not.toContain('private-fixture');
 });
});
