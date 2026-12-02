'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, Network, Target } from 'lucide-react';
import { MachineVisualExplorer, type MachineExplorerSelection } from '@/components/digital-twin/MachineVisualExplorer';
import { ResponsiveDialog } from '@/components/shared/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { formatFunctionalLocationDisplay } from '@/lib/functional-location/display';
import type { FunctionalLocationProjection } from '@/types';

export type PmTargetAsset = {
  id: string;
  name: string;
  assetTag: string;
  location?: string | null;
  functionalLocation?: FunctionalLocationProjection | null;
  description?: string | null;
  imageUrl?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  criticality?: string | null;
  status?: string | null;
  specification?: string | null;
};

interface Props {
  asset: PmTargetAsset | null;
  componentId: string | null;
  technicalPath?: Array<{ id: string; name: string; componentCode?: string | null }>;
  onChange: (componentId: string | null, path: Array<{ id: string; name: string; componentCode?: string | null }>) => void;
}

export function PmTargetTreePicker({ asset, componentId, technicalPath = [], onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<MachineExplorerSelection>({ component: null, path: [] });
  const locationDisplay = formatFunctionalLocationDisplay(asset);
  const locationPath = locationDisplay.path === '—' ? 'No functional location assigned' : locationDisplay.path;
  const locationCode = locationDisplay.code;
  const technicalLabel = useMemo(() => {
    if (!asset) return 'Select an asset first';
    if (!componentId || technicalPath.length === 0) return `${asset.name} · Choose a registered part`;
    return [asset.name, ...technicalPath.map((item) => item.componentCode || item.name)].join(' › ');
  }, [asset, componentId, technicalPath]);

  useEffect(() => {
    setDraft({ component: null, path: [] });
  }, [asset?.id]);

  const openPicker = () => {
    setOpen(true);
  };

  const eligible=draft.component?.componentType==='part'&&!['decommissioned','uncommissioned'].includes(draft.component?.lifecycleStatus||'');
  const confirm = () => {
    if(!eligible)return;
    onChange(
      draft.component?.id || null,
      draft.path.map((item) => ({ id: item.id, name: item.name, componentCode: item.componentCode })),
    );
    setOpen(false);
  };

  return (
    <>
      <div className="space-y-3 rounded-lg border bg-muted/15 p-3">
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" className="w-full sm:w-auto" onClick={openPicker} disabled={!asset}>
            <Target className="mr-1.5 h-3.5 w-3.5" />Choose PM Part
          </Button>
        </div>
        <div className="min-w-0 rounded-md border bg-background/70 px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><MapPin className="h-3 w-3" />Location Path</p>
          <p className="mt-1 break-words text-xs font-medium" title={locationPath}>{locationPath}</p>
          {locationCode && <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground">{locationCode}</p>}
        </div>
        <div className="min-w-0 rounded-md border bg-background/70 px-3 py-2">
          <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Network className="h-3 w-3" />Technical Path</p>
          <p className="mt-1 break-words text-xs font-medium" title={technicalLabel}>{technicalLabel}</p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{componentId ? 'Exact coded part selected' : 'A part is required; the machine is context only'}</p>
        </div>
      </div>

      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        size="explorer"
        title="Choose PM Part"
        description="Expand the hierarchy and select a coded Part. The machine and intermediate assemblies provide navigation only."
        footer={<div className="flex w-full justify-end gap-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="button" onClick={confirm} disabled={!eligible}>Use Selected Part</Button></div>}
      >
        {asset && (
          <MachineVisualExplorer
            key={`${asset.id}:${componentId || 'machine'}`}
            asset={{
              id: asset.id,
              name: asset.name,
              assetTag: asset.assetTag,
              description: asset.description,
              imageUrl: asset.imageUrl,
              manufacturer: asset.manufacturer,
              model: asset.model,
              criticality: asset.criticality,
              status: asset.status,
              specification: asset.specification,
            }}
            initialComponentId={componentId}
            selectionMode
            onSelectionChange={setDraft}
          />
        )}
      </ResponsiveDialog>
    </>
  );
}
