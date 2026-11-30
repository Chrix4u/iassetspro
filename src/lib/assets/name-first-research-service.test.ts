import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {defaultProfiles} from '@/lib/ai/industrial-profiles';
const mocks=vi.hoisted(()=>({config:vi.fn(),key:vi.fn(),run:vi.fn(),reserve:vi.fn(),count:vi.fn(),create:vi.fn(),lock:vi.fn(),transaction:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{$transaction:mocks.transaction}}));
vi.mock('@/lib/ai/industrial-credentials',()=>({resolveProviderKey:mocks.key}));
vi.mock('@/lib/ai/industrial-client',()=>({getSpecialistConfig:mocks.config,runSpecialist:mocks.run,reserveSpecialist:mocks.reserve,SpecialistError:class extends Error{constructor(message:string,public status:number|null){super(message);}}}));
import {researchPublicMachineName} from './name-first-research-service';
const actor={userId:'synthetic-user',plantId:'synthetic-plant'};
const profile={provider:'gemini' as const,model:'gemini-2.5-flash-lite',dailyLimit:3,monthlyLimit:10};
beforeEach(()=>{
 vi.resetAllMocks();
 const profiles=defaultProfiles();profiles.research=profile;
 mocks.config.mockResolvedValue({legacy:null,profiles});mocks.key.mockReturnValue('synthetic-key');
 mocks.count.mockResolvedValue(0);mocks.create.mockResolvedValue({});mocks.lock.mockResolvedValue(1);
 mocks.transaction.mockImplementation(async(fn)=>fn({$executeRawUnsafe:mocks.lock,auditLog:{count:mocks.count,create:mocks.create}}));
 vi.stubGlobal('fetch',vi.fn().mockRejectedValue(Error('Unexpected external request')));
});
afterEach(()=>vi.unstubAllGlobals());
describe('name-first provider routing',()=>{
 it('calls configured Gemini with only public name, actor budget and transient result',async()=>{
  const grounded={text:'Synthetic ephemeral answer',grounding:[{title:'Synthetic link',uri:'https://example.com/reference'}],searchSuggestionsHtml:'<div>Ephemeral widget</div>'};mocks.run.mockResolvedValue(grounded);
  const result=await researchPublicMachineName('Public pump model',actor);
  expect(mocks.run).toHaveBeenCalledTimes(1);
  expect(mocks.run).toHaveBeenCalledWith('research',[{role:'user',content:expect.stringContaining('Public pump model')}],{ground:true,maxTokens:1800},actor,profile);
  expect(mocks.run.mock.calls[0][1][0].content).not.toContain(actor.plantId);
  expect(result.research).toMatchObject({provider:'gemini',status:'complete',candidates:[]});
  expect(result.groundedAnswer?.text).toBe(grounded.text);
  expect(JSON.stringify(mocks.create.mock.calls)).not.toContain(grounded.text);
  expect(JSON.stringify(result.research)).not.toContain(grounded.grounding[0].uri);
  expect(fetch).not.toHaveBeenCalled();
 });
 it('does not send Gemini failure to Z.ai or another vendor',async()=>{
  mocks.run.mockRejectedValue(Error('Synthetic failure'));
  const result=await researchPublicMachineName('Public model',actor);
  expect(result.research.status).toBe('unavailable');expect(result.groundedAnswer).toBeUndefined();expect(fetch).not.toHaveBeenCalled();
 });
 it('does not dispatch when budget or credential is unavailable',async()=>{
  mocks.count.mockResolvedValue(1);
  expect((await researchPublicMachineName('Public model',actor)).research.status).toBe('limited');
  expect(mocks.run).not.toHaveBeenCalled();
  mocks.key.mockReturnValue('');
  expect((await researchPublicMachineName('Public model',actor)).research.status).toBe('unavailable');
  expect(mocks.run).not.toHaveBeenCalled();
 });
});
