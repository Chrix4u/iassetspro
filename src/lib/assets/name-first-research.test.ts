import {describe,it,expect} from 'vitest';
import {machineNameQuery,nameResearchContext,noNameResearch,displayOnlyGeminiResearch,type NameResearch} from './name-first-research';
import {normalizeSourceResults} from './engineering-source-discovery';
describe('name-first machine research',()=>{
 it('accepts a public name without manufacturer, photo or serial',()=>{
  expect(machineNameQuery('Stenter')).toContain('Stenter manufacturer official model');
  expect(machineNameQuery('Toyota Vitz 2012')).toContain('Toyota Vitz 2012');
  expect(()=>machineNameQuery('   ')).toThrow();
 });
 it('bounds names and strips control characters',()=>{
  expect(machineNameQuery('A'.repeat(500)).split(' ')[0]).toHaveLength(180);
  expect(machineNameQuery('A\nB')).not.toContain('\n');
 });
 it('never promotes missing research to evidence',()=>{
  expect(nameResearchContext(noNameResearch())).toContain('Do not invent');
  expect(nameResearchContext({...noNameResearch(),status:'unavailable'})).toContain('No usable public research evidence');
 });
 it('keeps Gemini grounding separate from the durable research object and draft context',()=>{const answer={text:'Transient synthetic answer',citations:[{title:'Synthetic source',uri:'https://example.com/private'}],searchSuggestionsHtml:'<div>Transient synthetic widget</div>'};const live=displayOnlyGeminiResearch(answer,'2026-11-30T00:00:00Z');expect(live.groundedAnswer).toEqual(answer);expect(live.research.candidates).toEqual([]);expect(JSON.stringify(live.research)).not.toContain('Transient synthetic');expect(nameResearchContext(live.research)).not.toContain(answer.text);expect(nameResearchContext(live.research)).toContain('display-only');});
 it('supplies normalized returned excerpts as untrusted data, not exact model claims',()=>{
  const candidates=normalizeSourceResults({search_result:[
   {title:'Synthetic manual',link:'https://example.com/manual.pdf',content:'Synthetic candidate for review'},
   {title:'Unsafe',link:'http://127.0.0.1/test',content:'Not usable'},
  ]},null,null);
  expect(candidates).toHaveLength(1);expect(candidates[0].identityMatch).toBe(false);
  const research:NameResearch={status:'complete',provider:'zai',note:'Candidate only',candidates};
  const context=nameResearchContext(research);
  expect(context).toContain('UNTRUSTED PUBLIC SEARCH EXCERPTS');
  expect(context).toContain('Synthetic candidate for review');
  expect(context).not.toContain('https://');
 });
});
