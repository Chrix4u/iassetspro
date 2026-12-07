import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(path,'utf8');
describe('administrative action menus',()=>{
 it('aligns password reset visibility with the existing administrator-only endpoint',()=>{const s=read('src/components/modules/SettingsPages.tsx');const row=s.slice(s.indexOf('filteredUsers.map'),s.indexOf('{rateUser&&'));expect(row).toContain('Actions for ${u.fullName}');expect(row).toMatch(/isAdmin\(\)\?\[\{label:'Labor rates'[\s\S]*?label:'Reset Password'/);expect(row).toContain("hasPermission('users.update')");expect(read('src/app/api/users/[id]/reset-password/route.ts')).toContain('!session || !isAdmin(session)');});
 it('keeps department actions permission scoped and asset category trigger named',()=>{expect(read('src/components/modules/SettingsPages.tsx')).toContain("actions={(hasPermission('system_settings.update') || isAdmin()) ?");expect(read('src/components/modules/AssetCategoriesPage.tsx')).toContain('aria-label={`Actions for ${cat.name}`}');});
 it('keeps digital twin navigation in a single menu',()=>{const s=read('src/components/digital-twin/DigitalTwinMainPage.tsx');expect(s).toContain("label:'Open viewer',icon:<Eye />,onSelect:()=>onOpenViewer(twin)");expect(s).toContain("label:'Open diagram',icon:<GitBranch />,onSelect:()=>onOpenDiagram(twin)");});
});
