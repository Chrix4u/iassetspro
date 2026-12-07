'use client';

import { formatUiDateTime } from '@/lib/date-display';
import React, { useCallback, useEffect, useId, useState } from 'react';
import { Gauge, Loader2, Plus, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type AssetMeterRecord = {
  id: string;
  assetId: string;
  name: string;
  unit: string;
  meterType: string;
  currentValue: number | string;
  lastReadingAt?: string | null;
  isActive: boolean;
};

interface Props {
  assetId: string;
  onChanged?: () => void;
  compact?: boolean;
  canCreate?: boolean;
  canRecordReading?: boolean;
}

export function AssetMetersPanel({
  assetId,
  onChanged,
  compact = false,
  canCreate = false,
  canRecordReading = false,
}: Props) {
  const fieldId = useId();
  const [loadError, setLoadError] = useState(false);
  const [meters, setMeters] = useState<AssetMeterRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [meterType, setMeterType] = useState('general');
  const [initialReading, setInitialReading] = useState('');
  const [readingMeterId, setReadingMeterId] = useState<string | null>(null);
  const [readingValue, setReadingValue] = useState('');
  const [readingDate, setReadingDate] = useState('');

  const loadMeters = useCallback(async () => {
    if (!assetId) { setMeters([]); return; }
    setLoading(true);
    setLoadError(false);
    try {
      const response = await api.get<AssetMeterRecord[]>(`/api/assets/${encodeURIComponent(assetId)}/meters`);
      if (!response.success) throw new Error(response.error || 'Failed to load asset meters');
      setMeters(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load asset meters');
      setMeters([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => { void loadMeters(); }, [loadMeters]);

  const addMeter = async () => {
    if (!name.trim() || !unit.trim()) { toast.error('Meter name and unit are required'); return; }
    const initialValue = initialReading.trim() === '' ? null : Number(initialReading);
    if (initialValue !== null && (!Number.isFinite(initialValue) || initialValue < 0)) { toast.error('Initial reading must be a nonnegative number'); return; }
    setSaving(true);
    try {
      const response = await api.post(`/api/assets/${encodeURIComponent(assetId)}/meters`, {
        name: name.trim(),
        unit: unit.trim(),
        meterType,
        initialValue,
      });
      if (!response.success) throw new Error(response.error || 'Failed to add meter');
      toast.success('Asset meter added');
      setName(''); setUnit(''); setMeterType('general'); setInitialReading('');
      await loadMeters();
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add meter');
    } finally {
      setSaving(false);
    }
  };

  const recordReading = async (meter: AssetMeterRecord) => {
    if (readingValue.trim() === '') {
      toast.error('Enter an observed meter reading; blank is not zero');
      return;
    }
    const value = Number(readingValue);
    if (!Number.isFinite(value) || value < 0) {
      toast.error('Reading must be a nonnegative number');
      return;
    }
    // datetime-local values have no offset. Convert in the operator's own
    // timezone rather than interpreting the local wall-clock time on the server.
    const observedAt = readingDate ? new Date(readingDate) : null;
    if (observedAt && Number.isNaN(observedAt.getTime())) {
      toast.error('Reading date is invalid');
      return;
    }
    setSaving(true);
    try {
      const response = await api.patch(`/api/assets/${encodeURIComponent(assetId)}/meters/${encodeURIComponent(meter.id)}`, {
        value,
        readingDate: observedAt?.toISOString(),
      });
      if (!response.success) throw new Error(response.error || 'Failed to record meter reading');
      toast.success('Meter reading recorded');
      setReadingMeterId(null); setReadingValue(''); setReadingDate('');
      await loadMeters();
      onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to record meter reading');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`min-w-0 rounded-xl border bg-card shadow-sm ${compact ? 'p-2.5' : 'p-4'}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-base font-semibold"><Gauge className="h-4 w-4" />Asset Meters</p>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground">Define machine meters and record observed readings. Meter-based PM inherits the meter unit. Choose Production Output for shift-survey tonnage, yards or pieces.</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => void loadMeters()} disabled={loading} aria-label="Refresh asset meters">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {canCreate && (
        <form className="mt-4 grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto]" onSubmit={event => { event.preventDefault(); void addMeter(); }}>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-name`} className="text-xs font-medium">Meter name</Label><Input id={`${fieldId}-name`} className="h-10 w-full min-w-0 text-sm" required value={name} onChange={(event) => setName(event.target.value)} placeholder="Operating Hours" /></div>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-type`} className="text-xs font-medium">Meter type</Label>
            <Select value={meterType} onValueChange={setMeterType}>
              <SelectTrigger id={`${fieldId}-type`} className="!h-10 w-full min-w-0 text-sm" aria-label="Asset meter type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="general">General</SelectItem>
                <SelectItem value="runtime">Operating hours</SelectItem>
                <SelectItem value="cycles">Cycles</SelectItem>
                <SelectItem value="production">Production Output</SelectItem>
                <SelectItem value="energy">Energy</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-unit`} className="text-xs font-medium">Unit</Label><Input id={`${fieldId}-unit`} className="h-10 w-full min-w-0 text-sm" required value={unit} onChange={(event) => setUnit(event.target.value)} placeholder={meterType === 'production' ? 'tonnes, yards, pieces' : 'hours'} /></div>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-initial`} className="text-xs font-medium">Initial reading</Label><Input id={`${fieldId}-initial`} className="h-10 w-full min-w-0 text-sm" aria-describedby={`${fieldId}-reading-help`} placeholder="Unknown" type="number" inputMode="decimal" min="0" step="any" value={initialReading} onChange={(event) => setInitialReading(event.target.value)} /></div>
          <Button type="submit" size="sm" className="h-10 w-full sm:col-span-2 xl:col-span-1" disabled={saving || !assetId || !name.trim() || !unit.trim()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Add Meter</Button>
          <p id={`${fieldId}-reading-help`} className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-5">Leave the initial reading blank if unknown. Enter 0 only if zero was actually observed.</p>
        </form>
      )}

      <div className="mt-3 space-y-2">
        {loading ? <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading meters…</div> : loadError ? (
          <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm">Unable to load asset meters. Use Refresh to try again.</div>
        ) : meters.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center"><Gauge className="h-6 w-6 text-muted-foreground" /><p className="text-sm font-medium">No asset meters yet</p><p className="max-w-md text-xs text-muted-foreground">{canCreate ? "Add an operating-hours, production-output or cycle-count meter using the fields above." : "No meters have been registered for this machine."}</p></div>
        ) : meters.map((meter) => (
          <div key={meter.id} className="rounded-md border p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0"><p className="truncate text-xs font-semibold">{meter.name}</p><p className="text-[10px] text-muted-foreground">Current Reading: <strong>{meter.lastReadingAt && Number.isFinite(Number(meter.currentValue)) ? `${meter.currentValue} ${meter.unit}` : "Not recorded"}</strong>{meter.lastReadingAt ? ` · ${formatUiDateTime(meter.lastReadingAt)}` : ''}</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-[10px]">{meter.unit}</Badge>
                <Badge variant="outline" className="text-[10px]">{meter.meterType === 'production' ? 'Production Output' : meter.meterType}</Badge>
                {canRecordReading && (
                  <Button type="button" variant="outline" size="sm" className="h-7 text-[10px]" onClick={() => {
                      setReadingMeterId(readingMeterId === meter.id ? null : meter.id);
                      setReadingValue(meter.lastReadingAt ? String(meter.currentValue) : '');
                      setReadingDate('');
                    }}>Record Reading</Button>
                )}
              </div>
            </div>
            {canRecordReading && readingMeterId === meter.id && (
              <div className="mt-2 grid gap-2 border-t pt-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="space-y-1"><Label className="text-[10px] uppercase text-muted-foreground">New reading</Label><Input className="h-8 text-xs" type="number" step="any" value={readingValue} onChange={(event) => setReadingValue(event.target.value)} /></div>
                <div className="space-y-1"><Label className="text-[10px] uppercase text-muted-foreground">Reading date</Label><Input className="h-8 text-xs" type="datetime-local" value={readingDate} onChange={(event) => setReadingDate(event.target.value)} /></div>
                <div className="flex items-end"><Button type="button" size="sm" className="h-8" onClick={() => void recordReading(meter)} disabled={saving}>Save Reading</Button></div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
