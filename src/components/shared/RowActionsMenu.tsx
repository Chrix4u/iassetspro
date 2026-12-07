'use client';
import type { ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type RowAction = { label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean; destructive?: boolean };
export function RowActionsMenu({ label, actions }: { label: string; actions: RowAction[] }) {
  if (!actions.length) return <span className="text-xs text-muted-foreground" aria-label="No available actions">—</span>;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={label} onClick={event => event.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" collisionPadding={8} className="z-[70] min-w-44" onClick={event => event.stopPropagation()}>
      {actions.map(action => <DropdownMenuItem key={action.label} disabled={action.disabled} variant={action.destructive ? 'destructive' : 'default'} onSelect={action.onSelect}>{action.icon}{action.label}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
