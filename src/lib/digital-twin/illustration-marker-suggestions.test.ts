import {describe,it,expect} from 'vitest';
import {parseIllustrationMarkerSuggestions} from './illustration-marker-suggestions';
const children=[{id:'registered-assembly'},{id:'registered-component'}];
describe('unverified vision marker suggestions',()=>{
 it('maps numeric labels to actual registered identities and accepts omission',()=>{
  expect(parseIllustrationMarkerSuggestions('{"markers":[{"index":2,"x":0.35,"y":0.7}]}',children)).toEqual([{componentId:'registered-component',x:.35,y:.7}]);
  expect(parseIllustrationMarkerSuggestions('{"markers":[]}',children)).toEqual([]);
 });
 it.each([
 '{"markers":[{"index":3,"x":0.5,"y":0.5}]}',
 '{"markers":[{"index":1,"x":1.1,"y":0.5}]}',
 '{"markers":[{"index":"1","x":0.5,"y":0.5}]}',
 '{"markers":[{"index":1,"x":0.5,"y":0.5},{"index":1,"x":0.3,"y":0.2}]}',
 '{"markers":[{"index":1,"x":0.5,"y":0.5,"componentId":"forged"}]}',
 '{"markers":[],"verified":true}',
 'not json'
 ])('rejects invalid model responses: %s',text=>expect(()=>parseIllustrationMarkerSuggestions(text,children)).toThrow());
});
