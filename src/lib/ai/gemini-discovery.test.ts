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
 it('never relays unknown provider text',()=>{
  expect(geminiDiscoveryError(400,{error:{message:'private-fixture'}}).message).not.toContain('private-fixture');
 });
});
