import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,chmodSync,rmSync,symlinkSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {credentialStatus,resolveProviderKey,saveVaultCredential,vaultReady,validateCredential} from '@/lib/ai/industrial-credentials';
let root:string,vault:string,master:string;
const key='synthetic-gemini-fixture-only-12345';
const legacy={provider:'zai-api',llmApiKey:'synthetic-zai-fixture',imageApiKey:'synthetic-zai-image'};
beforeEach(()=>{
 root=mkdtempSync(join(tmpdir(),'iassetspro-credential-test-'));
 vault=join(root,'vault');mkdirSync(vault,{mode:0o700});
 const secrets=join(root,'secrets');mkdirSync(secrets,{mode:0o700});
 master=join(secrets,'key');writeFileSync(master,randomBytes(32),{mode:0o600});
 vi.stubEnv('IASSETSPRO_AI_CREDENTIAL_ROOT',vault);
 vi.stubEnv('IASSETSPRO_AI_CREDENTIAL_MASTER_FILE',master);
 vi.stubEnv('IASSETSPRO_GEMINI_API_KEY','');
 vi.stubEnv('IASSETSPRO_ZAI_API_KEY','');
});
afterEach(()=>{vi.unstubAllEnvs();rmSync(root,{recursive:true,force:true});});
describe('independent encrypted provider credentials',()=>{
 it('stores ciphertext only with private permissions and preserves legacy Z.ai',()=>{
  expect(vaultReady()).toBe(true);
  expect(credentialStatus('gemini',legacy).configured).toBe(false);
  const updatedAt=saveVaultCredential('gemini',key);
  expect(readFileSync(join(vault,'gemini.json'),'utf8')).not.toContain(key);
  expect(statSync(join(vault,'gemini.json')).mode&0o777).toBe(0o600);
  expect(credentialStatus('gemini',legacy)).toEqual({provider:'gemini',source:'vault',configured:true,updatedAt});
  expect(resolveProviderKey('gemini',legacy)).toBe(key);
  expect(resolveProviderKey('zai-api',legacy)).toBe(legacy.llmApiKey);
  expect(JSON.stringify(credentialStatus('gemini',legacy))).not.toContain(key);
  saveVaultCredential('gemini',key+'-replacement');
  expect(resolveProviderKey('gemini',legacy)).toBe(key+'-replacement');
 });
 it('respects operator environment keys and refuses invalid input',()=>{
  saveVaultCredential('gemini',key);
  vi.stubEnv('IASSETSPRO_GEMINI_API_KEY','synthetic-operator-key');
  expect(credentialStatus('gemini',legacy).source).toBe('environment');
  expect(resolveProviderKey('gemini',legacy)).toBe('synthetic-operator-key');
  for(const value of ['****masked-value','too short','key with whitespace','key\nwith\nlines',null])expect(()=>validateCredential(value)).toThrow();
 });
 it('fails closed for corruption, swapped provider ciphertext, unsafe permissions and symlinks',()=>{
  saveVaultCredential('gemini',key);
  writeFileSync(join(vault,'openai.json'),readFileSync(join(vault,'gemini.json')),{mode:0o600});
  expect(credentialStatus('openai',legacy).source).toBe('unavailable');
  const path=join(vault,'gemini.json');
  const record=JSON.parse(readFileSync(path,'utf8'));record.tag=Buffer.alloc(16).toString('base64');writeFileSync(path,JSON.stringify(record));
  expect(()=>resolveProviderKey('gemini',legacy)).toThrow();
  saveVaultCredential('gemini',key);chmodSync(path,0o644);
  expect(credentialStatus('gemini',legacy).source).toBe('unavailable');
  chmodSync(vault,0o755);expect(vaultReady()).toBe(false);
  chmodSync(vault,0o700);
  rmSync(path);symlinkSync(master,path);
  expect(credentialStatus('gemini',legacy).source).toBe('unavailable');
 });
});
