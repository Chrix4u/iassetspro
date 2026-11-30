'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { useAuthStore } from '@/stores/authStore';
import { ShieldCheck, RefreshCw } from 'lucide-react';
type Result={scope:string;checkedAt:string;checks:Array<{key:string;flagged:number}>;checksWithFindings:number};
export function OperationalIntegrityPanel(){
  const isAdmin=useAuthStore(state=>state.isAdmin());
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState('');
  if(!isAdmin)return null;
  const run=async()=>{
    setBusy(true);setError('');setResult(null);
    try{
      // The button explicitly requests a system-wide administrator report,
      // not the current plant's normal operational workspace.
      const res=await api.get<Result>('/api/audit-logs/operational-integrity',{headers:{'x-plant-id':''},cache:'no-store'});
      if(res.success&&res.data)setResult(res.data);
      else setError(res.error||'Integrity audit did not complete');
    }catch{setError('Integrity audit could not complete');}
    finally{setBusy(false);}
  };
  return <Card data-testid="operational-integrity-panel">
    <CardHeader className="gap-2">
      <CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4"/>Operational data integrity</CardTitle>
      <CardDescription>Administrator-only, all-plant read-only review. Thirteen consistency checks return counts, never record identifiers. A finding requires investigation; nothing is repaired automatically.</CardDescription>
      <Button type="button" variant="outline" size="sm" className="w-fit max-w-full" disabled={busy} onClick={run}><RefreshCw className={busy?'h-4 w-4 animate-spin':'h-4 w-4'}/>{busy?'Checking integrity…':'Run all-plant integrity audit'}</Button>
    </CardHeader>
    <CardContent>
      {error&&<Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      {!result&&!error&&!busy&&<p className="text-sm text-muted-foreground">Not checked in this session.</p>}
      {result&&<div className="space-y-3">
        <p role="status" className="text-sm font-medium">{result.checks.length} checks completed; {result.checksWithFindings} with findings.</p>
        <p className="text-xs text-muted-foreground">Checked {new Date(result.checkedAt).toLocaleString('en-GB')} · All plants. These checks do not certify physical machine accuracy.</p>
        <div className="divide-y rounded-md border">{result.checks.map(check=><div key={check.key} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span className="min-w-0 break-words capitalize">{check.key.replaceAll('_',' ')}</span><Badge variant={check.flagged?'destructive':'secondary'}>{check.flagged}</Badge></div>)}</div>
      </div>}
    </CardContent>
  </Card>;
}
