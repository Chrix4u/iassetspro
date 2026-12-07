import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(file:string)=>readFileSync('src/components/'+file+'.tsx','utf8');
describe('compact maintenance row actions',()=>{
 it('uses one accessible menu with disabled actions, permission-empty state and isolated row clicks',()=>{const s=read('shared/RowActionsMenu');expect(s).toContain('aria-label={label}');expect(s.match(/<DropdownMenuTrigger/g)).toHaveLength(1);expect(s).toContain('disabled={action.disabled}');expect(s).toContain('No available actions');expect(s).toContain('event.stopPropagation()');});
 it('keeps PM trigger card and table permissions, pending toggle protection and confirmation handler',()=>{const s=read('modules/PmTriggersPage');expect(s.match(/<RowActionsMenu/g)).toHaveLength(2);expect(s).toContain('disabled: toggling');expect(s).toContain('disabled:toggleLoading === trigger.id');expect(s).toContain('canDelete ?');expect(s).toContain('setDeleteDialogOpen(true)');});
 it('preserves queue retry eligibility and existing removal callback',()=>{const s=read('modules/QueueManagerPage');expect(s).toContain('job.status === \'failed\' ?');expect(s).toContain('handleRemoveJob(selectedQueue, job.id)');expect(s).toContain('<RowActionsMenu');});
 it('retains planner and reliability detail navigation',()=>{expect(read('modules/PlannerWorkbench')).toContain('onSelect:()=>{setDetailWO(wo);setDetailSheetOpen(true);}');expect(read('modules/ReliabilityEngineeringPage')).toContain('onSelect:()=>viewDetail(fm.id)');});
});
