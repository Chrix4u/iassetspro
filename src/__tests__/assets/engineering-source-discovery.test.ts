import {describe,it,expect} from 'vitest';
import {engineeringSearchQuery,normalizeSourceResults,validateSourceFilename,validateSourceBytes,validateAcquisitionNotes,safeSourceUrl} from '@/lib/assets/engineering-source-discovery';
import {validatePublicSourceDownload,publicIPv4} from '@/lib/assets/public-engineering-download';
describe('engineering source discovery and safe acquisition',()=>{
 it('constructs a public query only from manufacturer and model',()=>{
  expect(engineeringSearchQuery('SKF','6205')).toContain('SKF 6205');
  expect(engineeringSearchQuery(null,'6205')).toBeNull();
 });
 it('uses actual structured provider hits, deduplicates and ranks identity matches, never manufactures URLs',()=>{
  const raw={search_result:[
   {title:'Catalogue',link:'https://www.skf.com/products/reference',content:'Industrial bearings'},
   {title:'SKF 6205 CAD',link:'https://www.skf.com/products/6205.step',content:'SKF 6205 bearing'},
   {title:'duplicate',link:'https://www.skf.com/products/6205.step'},
   {title:'wrong scheme',link:'javascript:alert(1)'},{title:'local',link:'https://127.0.0.1/file.step'},
   {title:'signed',link:'https://supplier.example.com/file.step?token=secret'},
  ]};
  const rows=normalizeSourceResults(raw,'SKF','6205');
  expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({title:'SKF 6205 CAD',kind:'cad',identityMatch:true});
  expect(rows[0].url).toBe(raw.search_result[1].link);
  expect(()=>normalizeSourceResults({answer:'invented sources'},'SKF','6205')).toThrow();
  expect(normalizeSourceResults({search_result:[]},'SKF','6205')).toEqual([]);
 });
 it('rejects unsafe supplier hosts, user credentials, query tokens, and nonfile URLs',()=>{
  expect(validatePublicSourceDownload('https://www.skf.com/files/6205.step','').filename).toBe('6205.step');
  for(const url of ['https://evil.example.com/file.step','https://www.skf.com.evil.example.com/file.step','https://www.skf.com:444/file.step','http://www.skf.com/file.step','https://user:pass@www.skf.com/file.step','https://www.skf.com/file.step?token=private','https://www.skf.com/product','https://www.skf.com/file.zip','https://www.skf.com/%2Fetc%2Ffile.step']){
   expect(()=>validatePublicSourceDownload(url,'')).toThrow();
  }
  expect(safeSourceUrl('https://127.0.0.1/private.pdf')).toBeNull();
 });
 it('rejects all private, link-local, documentation and nonpublic IP address classes',()=>{
  for(const ip of ['127.0.0.1','10.1.2.3','172.16.1.1','172.31.1.1','192.168.0.1','169.254.169.254','100.64.0.1','192.0.2.3','198.18.0.1','198.51.100.1','203.0.113.1','224.1.1.1','0.0.0.0','255.255.255.255','::1','::ffff:127.0.0.1']){
    expect(publicIPv4(ip)).toBe(false);
  }
  expect(publicIPv4('1.1.1.1')).toBe(true);
 });
 it('discovers actual returned image URLs separately from CAD and rejects mismatched image bytes',()=>{
  const rows=normalizeSourceResults({search_result:[{title:'Pump photo',link:'https://www.skf.com/files/pump.png',content:'Reference'}]},null,null);
  expect(rows[0].kind).toBe('image');expect(validatePublicSourceDownload(rows[0].url,'').format).toBe('png');
  expect(()=>validateSourceBytes(Buffer.from('<html>not a real image</html>'),'png')).toThrow();
  expect(()=>validateSourceFilename('diagram.svg')).toThrow();
 });
 it('requires actual bounded engineering file bytes and documented authorization',()=>{
  expect(validateSourceFilename('Drawing A.STEP')).toEqual({filename:'Drawing A.STEP',format:'step'});
  for(const name of ['../x.step','x.exe','step','a..pdf','x.pdf.exe','x/y.pdf'])expect(()=>validateSourceFilename(name)).toThrow();
  expect(()=>validateSourceBytes(Buffer.from('%PDF-1.4\nSynthetic fixture only\n'),'pdf')).not.toThrow();
  expect(()=>validateSourceBytes(Buffer.from('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;'),'step')).not.toThrow();
  expect(()=>validateSourceBytes(Buffer.from('<html>login required</html>'),'step')).toThrow();
  expect(()=>validateSourceBytes(Buffer.from('<html>login required</html>'),'pdf')).toThrow();
  expect(()=>validateAcquisitionNotes('A','short')).toThrow();
  expect(validateAcquisitionNotes('Rev A','Authorized source reference')).toEqual({revision:'Rev A',authorization:'Authorized source reference'});
 });
});
