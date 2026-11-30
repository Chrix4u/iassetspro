import {afterEach,describe,expect,it,vi} from 'vitest';
vi.mock('@/lib/db',()=>({db:{}}));
import {callSpecialist,geminiPayload,SpecialistError} from '@/lib/ai/industrial-client';
import {defaultProfiles,readProfiles,validateProfiles,providerKey,shouldFallback} from '@/lib/ai/industrial-profiles';
const profile=(provider:'gemini'|'openai'|'zai-api'|'anthropic',model:string)=>({provider,model,dailyLimit:5,monthlyLimit:50});
const messages=[{role:'user' as const,content:'Inspect the supplied machine reference.'}];
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('industrial specialist profiles',()=>{
 it('keeps existing production modes until explicitly changed',()=>{
  expect(defaultProfiles().intelligence.provider).toBe('legacy');
  expect(defaultProfiles().image.provider).toBe('legacy');
  expect(defaultProfiles().vision.provider).toBe('disabled');
  expect(readProfiles('invalid').research.provider).toBe('legacy');
 });
 it('isolates model routing and validates limits',()=>{
  const p=defaultProfiles();p.vision=profile('gemini','gemini-3.1-pro-preview');
  p.image=profile('gemini','gemini-3-pro-image');p.economyImage=profile('gemini','gemini-nano-banana-2.1');
  expect(validateProfiles(p)).toEqual(p);
  expect(()=>validateProfiles({...p,vision:profile('zai-api','glm-5.3')})).toThrow();
  expect(()=>validateProfiles({...p,image:{...p.image,monthlyLimit:0}})).toThrow();
  expect(()=>validateProfiles({...p,vision:{...p.vision,key:'not allowed'}})).toThrow();
  expect(()=>validateProfiles({...p,image:profile('gemini','https://bad.example')})).toThrow();
 });
 it('never reuses another vendor credential',()=>{
  vi.stubEnv('IASSETSPRO_GEMINI_API_KEY','');
  const legacy={provider:'zai-api',llmApiKey:'legacy-zai-key',imageApiKey:'legacy-image'};
  expect(providerKey('gemini',legacy)).toBe('');
  expect(providerKey('zai-api',legacy,true)).toBe('legacy-image');
  vi.stubEnv('IASSETSPRO_GEMINI_API_KEY','separate-google-key');
  expect(providerKey('gemini',legacy)).toBe('separate-google-key');
  expect(shouldFallback(429)).toBe(true);
  expect(shouldFallback(400)).toBe(false);expect(shouldFallback(401)).toBe(false);
 });
});
describe('native AI adapters',()=>{
 it('constructs native Gemini source, image resolution and grounding requests',()=>{
  const source={mimeType:'image/png' as const,data:'aGVsbG8='};
  const body=geminiPayload(messages,{source,image:true,resolution:'4K',aspectRatio:'16:9'});
  expect(body.contents[0].parts).toContainEqual({inlineData:source});
  expect(body.generationConfig).toEqual({responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:'16:9',imageSize:'4K'}});
  expect(geminiPayload(messages,{ground:true}).tools).toEqual([{googleSearch:{}}]);
 });
 it('uses fixed native Gemini endpoint and extracts real inline image data',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({candidates:[{content:{parts:[{thought:true,text:'private reasoning'},{text:'Reference'},{inlineData:{mimeType:'image/png',data:'aGVsbG8='}}]}}]})));
  vi.stubGlobal('fetch',fetcher);
  const result=await callSpecialist(profile('gemini','gemini-3-pro-image'),'test-key',messages,{image:true,resolution:'2K'});
  expect(fetcher.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent');
  expect(fetcher.mock.calls[0][1].headers['x-goog-api-key']).toBe('test-key');
  expect(result.image).toEqual({base64:'aGVsbG8=',mimeType:'image/png'});
  expect(result.text).toBe('Reference');
 });
 it('requires actual grounding metadata and never accepts a text-invented URL',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({candidates:[{content:{parts:[{text:'Example https://invented.example.com'}]}}]})))
  .mockResolvedValueOnce(new Response(JSON.stringify({candidates:[{content:{parts:[{text:'Search evidence'}]},groundingMetadata:{searchEntryPoint:{renderedContent:'<div><a href="https://www.google.com/search?q=SKF">SKF</a></div>'},groundingChunks:[{web:{title:'Official candidate',uri:'https://www.skf.com/catalogue'}},{web:{title:'Unsafe',uri:'javascript:alert(1)'}}]}}]})));
  vi.stubGlobal('fetch',fetcher);
  await expect(callSpecialist(profile('gemini','gemini-3.1-pro-preview'),'key',messages,{ground:true})).rejects.toThrow(/grounded/);
  const result=await callSpecialist(profile('gemini','gemini-3.1-pro-preview'),'key',messages,{ground:true});
  expect(result.grounding).toEqual([{title:'Official candidate',uri:'https://www.skf.com/catalogue'}]);
 });
 it('uses GPT Image compatible request fields and native image edits',async()=>{
  const fetcher=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({data:[{b64_json:'aGVsbG8='}]})));
  vi.stubGlobal('fetch',fetcher);
  const result=await callSpecialist(profile('openai','gpt-image-1.5'),'key',messages,{image:true});
  const body=JSON.parse(fetcher.mock.calls[0][1].body);
  expect(body).not.toHaveProperty('response_format');
  expect(result.image?.base64).toBe('aGVsbG8=');
  await callSpecialist(profile('openai','gpt-image-2.6-sunburst'),'key',messages,{image:true,source:{mimeType:'image/png',data:'aGVsbG8='}});
  expect(fetcher.mock.calls[1][0]).toBe('https://api.openai.com/v1/images/edits');
  expect(fetcher.mock.calls[1][1].body).toBeInstanceOf(FormData);
  expect(fetcher.mock.calls[1][1].body.get('image')).toBeInstanceOf(Blob);
  await expect(callSpecialist(profile('zai-api','glm-image'),'key',messages,{image:true,source:{mimeType:'image/png',data:'aGVsbG8='}})).rejects.toThrow(/reference-image/i);
 });
 it('uses native Anthropic messages without Bearer or system role in messages',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({content:[{type:'text',text:'OK'}]})));
  vi.stubGlobal('fetch',fetcher);
  await callSpecialist(profile('anthropic','claude-sonnet-4-6'),'key',[{role:'system',content:'Industrial assistant'},...messages]);
  const req=fetcher.mock.calls[0][1],body=JSON.parse(req.body);
  expect(req.headers['x-api-key']).toBe('key');expect(req.headers).not.toHaveProperty('Authorization');
  expect(body.system).toBe('Industrial assistant');expect(body.messages).toEqual(messages);
 });
 it('returns sanitized failure without leaking provider body or credential',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('PRIVATE CREDENTIAL RESPONSE',{status:401})));
  await expect(callSpecialist(profile('gemini','gemini-3.1-pro-preview'),'test-secret',messages)).rejects.toMatchObject({message:expect.stringContaining('key restrictions'),status:401});
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({error:{status:'FAILED_PRECONDITION',message:'User location unsupported; PRIVATE CREDENTIAL RESPONSE'}}),{status:400})));
  try{await callSpecialist(profile('gemini','gemini-3.1-pro-preview'),'test-secret',messages);throw Error('Expected rejection');}catch(error){expect(error).toMatchObject({message:expect.stringContaining('location eligibility'),status:400});expect((error as Error).message).not.toContain('PRIVATE CREDENTIAL RESPONSE');}
  expect(new SpecialistError('test',null).status).toBeNull();
 });
});
