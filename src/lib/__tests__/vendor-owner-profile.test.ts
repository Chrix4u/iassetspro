// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {mkdtempSync,statSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createOwnerProfileStore,ownerProfileForm,emptyOwnerProfile} from '../vendor-owner-profile';
import {ownerProfilePage,securityPage} from '../vendor-console-views';
const profile={displayName:'Fixture Example',jobTitle:'Administrator',email:'fixture@example.test',phone:'+233 200 000 000'};
describe('private non-authentication profile metadata',()=>{
 it('validates exact fields and rejects authority fields, duplicates and malformed contact data',()=>{
  expect(ownerProfileForm(new URLSearchParams(profile))).toEqual(profile);
  for(const p of [{...profile,customers:'all'},{...profile,email:'bad'},{...profile,phone:'invalid'},{...profile,displayName:'a'.repeat(81)}])expect(()=>ownerProfileForm(new URLSearchParams(p))).toThrow();
  const form=new URLSearchParams(profile);form.append('displayName','Other');expect(()=>ownerProfileForm(form)).toThrow();
 });
 it('persists separate scoped records without reading another profile',()=>{
  const root=mkdtempSync(join(tmpdir(),'profile-fixture-'));
  try{
   const store=createOwnerProfileStore(root,process.getuid!());
   expect(store.read('first')).toEqual(emptyOwnerProfile());
   store.save('first',profile);
   expect(statSync(join(root,'first.json')).mode&0o777).toBe(0o600);
   expect(createOwnerProfileStore(root,process.getuid!()).read('first')).toEqual(profile);
   expect(store.read('second')).toEqual(emptyOwnerProfile());
   expect(()=>store.read('../first')).toThrow();
   symlinkSync(join(root,'first.json'),join(root,'alias.json'));
   expect(()=>store.read('alias')).toThrow();
   writeFileSync(join(root,'invalid.json'),'{}',{mode:0o600});expect(()=>store.read('invalid')).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
 it('renders escaped personal details and honest password availability',()=>{
  const owner={id:'fixture',tokenHash:'a'.repeat(64),customers:['pilot']};
  const html=ownerProfilePage(owner,{...profile,displayName:'<script>fixture</script>'});
  expect(html).toContain('&lt;script&gt;fixture&lt;/script&gt;');
  expect(html).not.toContain('<script>fixture</script>');
  expect(html).toContain('Username (read-only)');
  expect(html).toContain('not a login identifier');
  expect(html).toContain('Save changes');
  expect(securityPage(owner,1)).toContain('Password changes are not enabled yet');
  expect(securityPage(owner,1,undefined,true)).toContain('name="currentPassword"');
 });
});
