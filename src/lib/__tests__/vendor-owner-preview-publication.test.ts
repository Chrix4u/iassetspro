import {describe,it,expect} from 'vitest';
import {verifyPreviewConnection} from '../vendor-owner-preview-publication';
const endpoint={customerId:'fixture',host:'db.example.test',port:5432,database:'fixture_db',user:'inspection'};
const url='postgresql://preview:fixture@db.example.test:5432/fixture_db?sslmode=verify-full';
describe('protected preview connection',()=>{
 it('allows an exact separate reviewed target',()=>expect(verifyPreviewConnection(url,endpoint,'preview')).toBe(url));
 it('refuses different endpoint, inspection role, transport and overrides',()=>{
  for(const candidate of [url.replace('fixture_db','other_db'),url.replace('5432','6432'),url.replace('db.example.test','other.example.test'),url.replace('preview:','inspection:'),url.replace('verify-full','require'),url+'&options=override',url+'&sslmode=verify-full',url+'&schema=other'])expect(()=>verifyPreviewConnection(candidate,endpoint,'preview')).toThrow();
  expect(()=>verifyPreviewConnection(url.replace('preview:','inspection:'),endpoint,'inspection')).toThrow();
 });
});
