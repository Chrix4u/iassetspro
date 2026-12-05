'use client';

import { showConfirm } from '@/components/shared/AppDialogProvider';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/authStore';
import { api } from '@/lib/api';
import type { InventoryItem } from '@/types';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DatePicker } from '@/components/ui/datetime-picker';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ResponsiveDialog } from '@/components/shared/ResponsiveDialog';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/accordion';
import {
  Package, Plus, Search, Pencil, Trash2, MoreHorizontal, AlertTriangle,
  TrendingUp, ArrowUpDown, History, X, ShoppingCart, Building, FolderOpen,
  ChevronRight,
  MapPin, ArrowRightLeft, FileText, Truck, Download, RefreshCw, Eye,
  CheckCircle2, Check, ClipboardCheck, ClipboardList, Clock, Filter, DollarSign, Box, Star,
  XCircle, Loader2, Wrench,
} from 'lucide-react';
import { EmptyState, StatusBadge, PriorityBadge, getInitials, formatDate, formatDateTime, timeAgo, LoadingSkeleton, formatCurrency } from '@/components/shared/helpers';
import { AsyncSearchableSelect, SearchableSelect } from '@/components/ui/searchable-select';

export function InventoryPage() {
  const { hasPermission, isAdmin, user } = useAuthStore();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  // Delete
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // Stock movement
  const [movementOpen, setMovementOpen] = useState(false);
  const [movType, setMovType] = useState('in');
  const [movItemId, setMovItemId] = useState('');
  const [movLocation,setMovLocation]=useState('');
  const [movementLocations,setMovementLocations]=useState<any[]>([]);
  useEffect(()=>{if(movementOpen)api.get<any>('/api/inventory/locations').then(res=>setMovementLocations(res.success?res.data||[]:[])).catch(()=>setMovementLocations([]));},[movementOpen]);
  const [movQty, setMovQty] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movLoading, setMovLoading] = useState(false);
  // Stock movements list
  const [selectedMovItemId, setSelectedMovItemId] = useState<string | null>(null);
  const [movementsSheetOpen, setMovementsSheetOpen] = useState(false);
  const [stockMovements, setStockMovements] = useState<any[]>([]);
  // Purchased reusable tools: receive into inventory first, then commission into the Tool Registry.
  const [commissionItem, setCommissionItem] = useState<any | null>(null);
  const [commissionQty, setCommissionQty] = useState('1');
  const [commissionCategory, setCommissionCategory] = useState('General');
  const [commissioning, setCommissioning] = useState(false);
  const canCommissionTools = isAdmin()
    || hasPermission('inventory.stock_out')
    || hasPermission('inventory.manage')
    || (user?.roles || []).some((role: any) =>
      ['inventory_manager', 'store_keeper', 'tools_shop_attendant'].includes(role.slug),
    );
  // KPI data from API
  const [kpi, setKpi] = useState<{
    total: number;
    byCategory: Record<string, number>;
    lowStock: number;
    totalValue: number;
    avgUnitCost: number;
    pendingRequests: number;
    pendingAdjustments: number;
    movements: { thisMonth: number; lastMonth: number; trendPercent: number };
    stockSummary: { totalQuantity: number; totalMinLevels: number; totalMaxCapacity: number };
  } | null>(null);

  const emptyForm = { itemCode: '', name: '', description: '', category: 'spare_part', unitOfMeasure: 'each', currentStock: '', minStockLevel: '', maxStockLevel: '', reorderQuantity: '', unitCost: '', supplier: '', location: '', locationId: '', binLocation: '', plantId: '' };
  const [form, setForm] = useState(emptyForm);

  const loadData = useCallback(() => {
    api.get<any[]>('/api/inventory').then((iRes) => {
      if (iRes.success && iRes.data) setItems(Array.isArray(iRes.data) ? iRes.data : []);
      setLoading(false);
    });
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    api.get('/api/inventory/kpi').then((res: any) => {
      if (res.success && res.data) setKpi(res.data);
    });
  }, []);

  const filteredItems = useMemo(() => {
    return items.filter(i => {
      if (searchText) { const q = searchText.toLowerCase(); if (!i.name.toLowerCase().includes(q) && !i.itemCode.toLowerCase().includes(q)) return false; }
      if (categoryFilter !== 'all' && i.category !== categoryFilter) return false;
      if (lowStockOnly && i.currentStock > i.minStockLevel) return false;
      return true;
    });
  }, [items, searchText, categoryFilter, lowStockOnly]);

  const stats = useMemo(() => {
    const lowStock = items.filter(i => i.currentStock <= i.minStockLevel).length;
    const totalValue = items.reduce((sum, i) => sum + (i.currentStock * (i.unitCost || 0)), 0);
    return { total: items.length, lowStock, totalValue };
  }, [items]);

  const openCreate = () => { setEditId(null); setForm(emptyForm); setDialogOpen(true); };
  const openEdit = (i: any) => { setEditId(i.id); setForm({ itemCode: i.itemCode, name: i.name, description: i.description || '', category: i.category || 'spare_part', unitOfMeasure: i.unitOfMeasure || 'each', currentStock: i.currentStock?.toString() || '', minStockLevel: i.minStockLevel?.toString() || '', maxStockLevel: i.maxStockLevel?.toString() || '', reorderQuantity: i.reorderQuantity?.toString() || '', unitCost: i.unitCost?.toString() || '', supplier: i.supplier || '', location: i.location || '', locationId: i.locationId || '', binLocation: i.binLocation || '', plantId: i.plantId || '' }); setDialogOpen(true); };

  const handleSave = async () => {
    if (!form.name || !form.itemCode) { toast.error('Name and item code required'); return; }
    const existing = items.find(i=>i.id===editId);
    const binding = !!(editId && existing && !existing.locationId && form.locationId);
    if(binding&&!await showConfirm({title:'Confirm physical stock location',description:'Confirm the entire recorded balance is physically in the selected registered location. This does not move or adjust stock.',confirmLabel:'Confirm location'}))return;
    setSaving(true);
    const payload: any = { ...form, locationId: form.locationId || null, confirmLocation: binding, currentStock: form.currentStock ? parseFloat(form.currentStock) : 0, minStockLevel: form.minStockLevel ? parseFloat(form.minStockLevel) : 0, maxStockLevel: form.maxStockLevel ? parseFloat(form.maxStockLevel) : undefined, reorderQuantity: form.reorderQuantity ? parseFloat(form.reorderQuantity) : undefined, unitCost: form.unitCost ? parseFloat(form.unitCost) : undefined };
    const res = editId ? await api.put(`/api/inventory/${editId}`, payload) : await api.post('/api/inventory', payload);
    if (res.success) { toast.success(editId ? 'Item updated' : 'Item created'); setDialogOpen(false); loadData(); } else { toast.error(res.error || 'Failed'); }
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const res = await api.delete(`/api/inventory/${deleteId}`);
    if (res.success) { toast.success('Item deleted'); setDeleteId(null); loadData(); }
    else { toast.error(res.error || 'Failed to delete'); }
  };

  const handleStockMovement = async () => {
    if(movType!=='adjustment'&&items.find(i=>i.id===movItemId)?.locationId&&!movLocation){toast.error('Select the actual storage location');return;}
    if (!movItemId || !movQty) { toast.error('Item and quantity required'); return; }
    setMovLoading(true);
    const res = await api.post(`/api/inventory/${movItemId}/stock-movements`, { type: movType, quantity: Number(movQty), reason: movReason || undefined,...(movLocation&&movType!=='adjustment'?{locationId:movLocation}:{}) });
    if (res.success) { toast.success('Stock movement recorded'); setMovementOpen(false); setMovQty(''); setMovReason(''); loadData(); }
    else { toast.error(res.error || 'Failed'); }
    setMovLoading(false);
  };

  const loadMovements = useCallback((itemId: string) => {
    setSelectedMovItemId(itemId);
    setMovementsSheetOpen(true);
    api.get<any[]>(`/api/inventory/${itemId}/stock-movements`).then(res => {
      if (res.success && res.data) setStockMovements(Array.isArray(res.data) ? res.data : []);
    });
  }, []);

  const handleCommissionTools = async () => {
    if (!commissionItem) return;
    const quantity = Number.parseInt(commissionQty, 10);
    if (!Number.isInteger(quantity) || quantity <= 0) { toast.error('Enter a positive whole-number quantity'); return; }
    if (quantity > commissionItem.currentStock) { toast.error(`Only ${commissionItem.currentStock} received units are available to commission`); return; }
    setCommissioning(true);
    try {
      const res = await api.post(`/api/inventory/${commissionItem.id}/commission-tools`, {
        quantity,
        toolCategory: commissionCategory.trim() || 'General',
        condition: 'new',
      });
      if (res.success) {
        toast.success(`${quantity} purchased tool${quantity === 1 ? '' : 's'} commissioned to the Tool Registry`);
        setCommissionItem(null);
        setCommissionQty('1');
        setCommissionCategory('General');
        loadData();
      } else toast.error(res.error || 'Failed to commission tools');
    } catch { toast.error('Failed to commission tools'); } finally { setCommissioning(false); }
  };

  if (loading) return <LoadingSkeleton />;

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory</h1>
          <p className="text-muted-foreground text-sm mt-1">Manage spare parts, consumables, and supplies</p>
        </div>
        <div className="flex gap-2">
          {(hasPermission('inventory.manage') || hasPermission('inventory.stock_in') || hasPermission('inventory.stock_out') || isAdmin()) && <Button variant="outline" onClick={() => { setMovItemId(''); setMovLocation(''); setMovQty(''); setMovReason(''); setMovType('in'); setMovementOpen(true); }} className="gap-1.5"><ArrowUpDown className="h-4 w-4" />Stock Movement</Button>}
          {(hasPermission('inventory.create') || isAdmin()) && <Button onClick={openCreate} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-1.5" />Add Item</Button>}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card className="border-0 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Items</CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpi?.total ?? stats.total}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {kpi?.byCategory ? `${Object.keys(kpi.byCategory).length} categories` : 'across all categories'}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Stock Value</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(kpi?.totalValue ?? stats.totalValue)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {kpi?.avgUnitCost != null ? `Avg ${formatCurrency(kpi.avgUnitCost)}/unit` : 'total inventory value'}
            </p>
          </CardContent>
        </Card>
        <Card className={"border-0 shadow-sm" + ((kpi?.lowStock ?? stats.lowStock) > 0 ? ' border-l-4 border-l-amber-400' : '')}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Low Stock</CardTitle>
            <AlertTriangle className={`h-4 w-4 ${(kpi?.lowStock ?? stats.lowStock) > 0 ? 'text-amber-500' : 'text-muted-foreground'}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${(kpi?.lowStock ?? stats.lowStock) > 0 ? 'text-amber-600' : ''}`}>{kpi?.lowStock ?? stats.lowStock}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {(kpi?.lowStock ?? stats.lowStock) > 0 ? 'items below min level' : 'all items in stock'}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Requests</CardTitle>
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpi?.pendingRequests ?? 0}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {kpi?.pendingRequests != null ? 'awaiting approval' : 'pending requests'}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Movements This Month</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpi?.movements?.thisMonth ?? 0}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {kpi?.movements?.trendPercent != null
                ? (kpi.movements.trendPercent >= 0 ? '+' : '') + kpi.movements.trendPercent.toFixed(1) + '% vs last month'
                : 'stock movements'}
            </p>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Adjustments</CardTitle>
            <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpi?.pendingAdjustments ?? 0}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {kpi?.pendingAdjustments != null ? 'awaiting review' : 'pending adjustments'}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="filter-row flex flex-wrap gap-3 items-center">
        <div className="relative min-w-[200px] flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search inventory..." value={searchText} onChange={e => setSearchText(e.target.value)} className="pl-9" />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-[170px]"><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Categories</SelectItem><SelectItem value="spare_part">Spare Part</SelectItem><SelectItem value="consumable">Consumable</SelectItem><SelectItem value="tool">Tool</SelectItem><SelectItem value="material">Material</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
        </Select>
        <label className="filter-row-checkbox flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={lowStockOnly} onChange={e => setLowStockOnly(e.target.checked)} className="rounded" />
          <span>Low Stock Only</span>
        </label>
      </div>

      <Card className="border-0 shadow-sm dark:bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Category</TableHead>
                <TableHead>Stock Level</TableHead>
                <TableHead className="hidden md:table-cell">Unit Cost</TableHead>
                <TableHead className="hidden lg:table-cell">Location</TableHead>
                <TableHead className="w-10">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredItems.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="h-48"><EmptyState icon={Package} title="No items found" description="Try adjusting your filters." /></TableCell></TableRow>
              ) : filteredItems.map(i => {
                const isLow = i.currentStock <= i.minStockLevel;
                const max = i.maxStockLevel || Math.max(i.minStockLevel * 2, i.currentStock, 100);
                const pct = Math.min(100, (i.currentStock / max) * 100);
                return (
                  <TableRow key={i.id} className={isLow ? 'bg-amber-50/50 dark:bg-amber-950/10' : ''}>
                    <TableCell className="font-mono text-xs">{i.itemCode}</TableCell>
                    <TableCell className="font-medium text-sm">{i.name}</TableCell>
                    <TableCell className="text-sm hidden md:table-cell capitalize">{i.category?.replace(/_/g, ' ')}</TableCell>
                    <TableCell>
                      <div className="w-24">
                        <div className="flex justify-between text-[10px] text-muted-foreground mb-0.5"><span>{i.currentStock}</span><span>{i.maxStockLevel || '—'}</span></div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className={`h-full rounded-full ${isLow ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-0.5">Min: {i.minStockLevel}</p>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm hidden md:table-cell">{i.unitCost ? formatCurrency(i.unitCost) : '-'}</TableCell>
                    <TableCell className="text-sm hidden lg:table-cell">{i.location || '-'}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {(hasPermission('inventory.update') || isAdmin()) && <DropdownMenuItem onClick={() => openEdit(i)}><Pencil className="h-3.5 w-3.5 mr-2" />Edit</DropdownMenuItem>}
                          <DropdownMenuItem onClick={() => loadMovements(i.id)}><History className="h-3.5 w-3.5 mr-2" />Movements</DropdownMenuItem>
                          {i.category === 'tool' && i.currentStock > 0 && canCommissionTools && (
                            <DropdownMenuItem onClick={() => { setCommissionItem(i); setCommissionQty('1'); setCommissionCategory('General'); }}>
                              <Wrench className="h-3.5 w-3.5 mr-2" />Commission to Tools
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          {(hasPermission('inventory.delete') || isAdmin()) && <DropdownMenuItem className="text-red-600" onClick={() => setDeleteId(i.id)}><Trash2 className="h-3.5 w-3.5 mr-2" />Delete</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </Card>

      <ResponsiveDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">{editId ? 'Edit Item' : 'Add Inventory Item'}</h2><p className="text-sm text-muted-foreground">{editId ? 'Update inventory item.' : 'Add a new item to inventory.'}</p></div>
          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Item Code *</Label><Input value={form.itemCode} onChange={e => setForm(f => ({ ...f, itemCode: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Name *</Label><Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            </div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={2} /></div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5"><Label>Category</Label>
                <Select value={form.category} onValueChange={v => setForm(f => ({ ...f, category: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="spare_part">Spare Part</SelectItem><SelectItem value="consumable">Consumable</SelectItem><SelectItem value="tool">Tool</SelectItem><SelectItem value="material">Material</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Unit of Measure</Label>
                <Select value={form.unitOfMeasure} onValueChange={v => setForm(f => ({ ...f, unitOfMeasure: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="each">Each</SelectItem><SelectItem value="kg">Kg</SelectItem><SelectItem value="liter">Liter</SelectItem><SelectItem value="meter">Meter</SelectItem><SelectItem value="set">Set</SelectItem><SelectItem value="box">Box</SelectItem><SelectItem value="roll">Roll</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Plant</Label>
                <AsyncSearchableSelect
                  value={form.plantId}
                  disabled={!!editId}
                  onValueChange={(val) => setForm(f => ({ ...f, plantId: val, locationId: '' }))}
                  fetchOptions={async () => {
                    const res = await api.get('/api/plants');
                    if (res.success && res.data) {
                      return (Array.isArray(res.data) ? res.data : []).map((p: any) => ({
                        value: p.id,
                        label: p.name,
                        group: p.city || p.location || undefined,
                      }));
                    }
                    return [];
                  }}
                  placeholder="Select plant..."
                />
                {editId && <p className="text-xs text-muted-foreground">Plant ownership is fixed. Use stock transfers to move materials.</p>}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-3">
              <div className="space-y-1.5"><Label>Current Stock</Label><Input type="number" disabled={!!editId} value={form.currentStock} onChange={e => setForm(f => ({ ...f, currentStock: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Min Stock Level</Label><Input type="number" value={form.minStockLevel} onChange={e => setForm(f => ({ ...f, minStockLevel: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Max Stock Level</Label><Input type="number" value={form.maxStockLevel} onChange={e => setForm(f => ({ ...f, maxStockLevel: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Reorder Qty</Label><Input type="number" value={form.reorderQuantity} onChange={e => setForm(f => ({ ...f, reorderQuantity: e.target.value }))} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Unit Cost (₵)</Label><Input type="number" value={form.unitCost} onChange={e => setForm(f => ({ ...f, unitCost: e.target.value }))} /></div>
              <div className="space-y-1.5"><Label>Supplier</Label>
                <AsyncSearchableSelect
                  value={form.supplier}
                  onValueChange={(val) => setForm(f => ({ ...f, supplier: val }))}
                  fetchOptions={async () => {
                    const res = await api.get('/api/suppliers');
                    if (res.success && res.data) {
                      return (Array.isArray(res.data) ? res.data : []).map((s: any) => ({
                        value: s.id,
                        label: s.name,
                      }));
                    }
                    return [];
                  }}
                  placeholder="Select supplier..."
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Registered location</Label>
                <AsyncSearchableSelect
                  value={form.locationId}
                  disabled={!form.plantId || !!items.find(i=>i.id===editId)?.locationId}
                  onValueChange={(val) => setForm(f => ({ ...f, locationId: val }))}
                  fetchOptions={async () => {
                    const res = await api.get('/api/inventory/locations');
                    if (res.success && res.data) {
                      return (Array.isArray(res.data) ? res.data : []).filter((l:any)=>l.plantId===form.plantId&&l.isActive).map((l: any) => ({
                        value: l.id,
                        label: l.name + (l.code ? ` (${l.code})` : ''),
                      }));
                    }
                    return [];
                  }}
                  deps={[form.plantId]}
                  placeholder="Select verified location..."
                />
                {editId && !form.locationId && form.location && <p className="text-xs text-muted-foreground">Legacy label: {form.location}. Confirm physical location before binding.</p>}
              </div>
              <div className="space-y-1.5"><Label>Bin Location</Label><Input value={form.binLocation} onChange={e => setForm(f => ({ ...f, binLocation: e.target.value }))} /></div>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 text-white">{saving ? <RefreshCw className="h-4 w-4 animate-spin mr-1.5" /> : null}{editId ? 'Save Changes' : 'Add Item'}</Button>
          </div>
        
      </ResponsiveDialog>

      {/* Delete Confirmation Dialog */}
      <ResponsiveDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">Delete Inventory Item</h2><p className="text-sm text-muted-foreground">Are you sure? This action cannot be undone.</p></div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </div>
        
      </ResponsiveDialog>

      {/* Stock Movement Dialog */}
      <ResponsiveDialog open={movementOpen} onOpenChange={setMovementOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">Stock Movement</h2><p className="text-sm text-muted-foreground">Record a stock movement.</p></div>
          <div className="space-y-4">
            <div className="space-y-1.5"><Label>Movement Type</Label>
              <Select value={movType} onValueChange={v=>{setMovType(v);setMovLocation('');}}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="in">Stock In</SelectItem><SelectItem value="out">Stock Out</SelectItem><SelectItem value="adjustment">Adjustment</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Item *</Label>
              <AsyncSearchableSelect
                value={movItemId}
                onValueChange={v=>{setMovItemId(v);setMovLocation('');}}
                fetchOptions={async () => {
                  const res = await api.get('/api/inventory?limit=999');
                  if (res.success && res.data) {
                    return (Array.isArray(res.data) ? res.data : []).map((it: any) => ({
                      value: it.id,
                      label: `${it.name} (${it.itemCode})`,
                    }));
                  }
                  return [];
                }}
                placeholder="Select item..."
                searchPlaceholder="Search items..."
              />
            </div>
            {movType!=='adjustment'&&items.find(i=>i.id===movItemId)?.locationId&&<div className="space-y-1.5"><Label>Storage location *</Label><SearchableSelect value={movLocation} onValueChange={setMovLocation} options={movementLocations.filter(l=>l.isActive&&l.plantId===items.find(i=>i.id===movItemId)?.plantId&&(movType==='in'||items.find(i=>i.id===movItemId)?.stockAllocations?.some((b:any)=>b.locationId===l.id&&b.availableQty>0))).map(l=>({value:l.id,label:l.name+' — '+(items.find(i=>i.id===movItemId)?.stockAllocations?.find((b:any)=>b.locationId===l.id)?.availableQty??0)+' available'}))} placeholder="Choose actual location"/><p className="text-xs text-muted-foreground">A reason is required for location-specific receipts and issues.</p></div>}
            <div className="space-y-1.5"><Label>Quantity *</Label><Input type="number" value={movQty} onChange={e => setMovQty(e.target.value)} placeholder="Enter quantity" /></div>
            <div className="space-y-1.5"><Label>Reason</Label><Textarea value={movReason} onChange={e => setMovReason(e.target.value)} placeholder="Optional reason..." rows={2} /></div>
            <Button className="w-full bg-emerald-600 hover:bg-emerald-700 text-white" disabled={movLoading} onClick={handleStockMovement}>
              {movLoading ? 'Recording...' : 'Record Movement'}
            </Button>
          </div>
        
      </ResponsiveDialog>

      <ResponsiveDialog open={!!commissionItem} onOpenChange={(open) => { if (!open) setCommissionItem(null); }}>
        <div className="space-y-1.5 mb-4">
          <h2 className="text-lg font-semibold leading-none tracking-tight">Commission Purchased Tools</h2>
          <p className="text-sm text-muted-foreground">Move received tool stock from Inventory into the reusable company Tool Registry for repair issue, custody, transfer and return.</p>
        </div>
        {commissionItem && <div className="space-y-4">
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <p className="font-medium">{commissionItem.name} <span className="font-mono text-xs text-muted-foreground">[{commissionItem.itemCode}]</span></p>
            <p className="text-xs text-muted-foreground mt-1">Received inventory available: {commissionItem.currentStock} {commissionItem.unitOfMeasure || 'each'}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Quantity *</Label><Input type="number" min="1" step="1" max={Math.floor(commissionItem.currentStock)} value={commissionQty} onChange={e => setCommissionQty(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Tool Category</Label><Input value={commissionCategory} onChange={e => setCommissionCategory(e.target.value)} placeholder="e.g. Hand Tool" /></div>
          </div>
          <p className="text-xs text-muted-foreground">Commissioning removes the quantity from ordinary inventory stock and creates an available TL-NNNN company-tool batch, so the same units are never counted twice.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCommissionItem(null)}>Cancel</Button>
            <Button onClick={handleCommissionTools} disabled={commissioning} className="bg-emerald-600 hover:bg-emerald-700 text-white">{commissioning ? 'Commissioning...' : 'Commission to Tool Registry'}</Button>
          </div>
        </div>}
      </ResponsiveDialog>

      {/* Stock Movements Sheet */}
      <Sheet open={movementsSheetOpen} onOpenChange={(open) => { if (!open) { setMovementsSheetOpen(false); setSelectedMovItemId(null); setStockMovements([]); } }}>
        <SheetContent className="sm:max-w-lg w-full overflow-y-auto">
          <SheetHeader className="mb-4">
            <SheetTitle className="flex items-center gap-2"><History className="h-5 w-5 text-emerald-600" /> Stock Movements</SheetTitle>
            <SheetDescription>For item: {items.find(it => it.id === selectedMovItemId)?.name || selectedMovItemId}</SheetDescription>
          </SheetHeader>
          {stockMovements.length === 0 ? (
            <EmptyState icon={History} title="No stock movements" description="No stock movements found for this item." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead>Previous</TableHead>
                  <TableHead>New</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stockMovements.map(m => (
                  <TableRow key={m.id}>
                    <TableCell><Badge variant="outline" className={`text-[10px] ${m.type === 'in' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : m.type === 'out' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>{m.type === 'in' ? 'Stock In' : m.type === 'out' ? 'Stock Out' : 'Adjustment'}</Badge></TableCell>
                    <TableCell className="text-right font-medium">{m.type === 'out' ? '-' : '+'}{m.quantity}</TableCell>
                    <TableCell>{m.previousStock ?? '-'}</TableCell>
                    <TableCell className="font-medium">{m.newStock ?? '-'}</TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">{m.reason || '-'}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDateTime(m.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
// --- InventoryItemsPage separator ---
export function InventoryItemsPage() {
  return <InventoryPage />;
}

export function InventoryCategoriesPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [selectedCat, setSelectedCat] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ name: '', code: '', description: '', parentId: '' });
  const [searchText, setSearchText] = useState('');

  const fetchCategories = async () => {
    try {
      const res = await api.get('/api/asset-categories');
      if (res.data) setCategories(res.data.categories || res.data || []);
    } catch { /* empty */ }
    setLoading(false);
  };

  useEffect(() => { fetchCategories(); }, []);

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const getChildren = (parentId: string | null) => categories.filter(c => (parentId ? c.parentId === parentId : !c.parentId));

  const countDescendants = (id: string): number => {
    let count = 0;
    categories.filter(c => c.parentId === id).forEach(c => { count += 1 + countDescendants(c.id); });
    return count;
  };

  const renderTree = (parentId: string | null, depth: number = 0) => {
    const children = getChildren(parentId);
    const q = searchText.toLowerCase();
    const filtered = q ? children.filter((c: any) => c.name?.toLowerCase().includes(q) || c.code?.toLowerCase().includes(q)) : children;
    return filtered.map((cat: any) => {
      const hasChildren = categories.some(c => c.parentId === cat.id);
      const isExpanded = expandedIds.has(cat.id);
      return (
        <div key={cat.id}>
          <div className="flex items-center gap-2 py-2.5 px-3 rounded-lg hover:bg-muted/50 transition-colors group" style={{ paddingLeft: `${depth * 24 + 12}px` }}>
            {hasChildren ? (
              <button onClick={() => toggleExpand(cat.id)} className="p-0.5 rounded hover:bg-muted">
                <ChevronRight className={`h-4 w-4 text-muted-foreground transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
              </button>
            ) : (
              <div className="w-5" />
            )}
            <FolderOpen className="h-4 w-4 text-amber-500 shrink-0" />
            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium truncate">{cat.name}</span>
              {cat.code && <span className="text-[10px] text-muted-foreground ml-2 font-mono">{cat.code}</span>}
            </div>
            <Badge variant="secondary" className="text-[10px] h-5">{cat._count?.assets ?? 0} items</Badge>
            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
              {(hasPermission('inventory.update') || isAdmin()) && <button onClick={() => { setSelectedCat(cat); setForm({ name: cat.name, code: cat.code || '', description: cat.description || '', parentId: cat.parentId || '' }); setEditOpen(true); }} className="p-1 rounded hover:bg-muted"><Pencil className="h-3.5 w-3.5 text-muted-foreground" /></button>}
              {(hasPermission('inventory.delete') || isAdmin()) && <button onClick={async () => { if (await showConfirm({title:"Delete category?",description:'Delete this category from the inventory hierarchy?',confirmLabel:"Delete category",tone:'destructive'})) { const r = await api.delete(`/api/asset-categories/${cat.id}`); if (r.success) { toast.success('Category deleted'); fetchCategories(); } else toast.error(r.error || 'Failed to delete'); } }} className="p-1 rounded hover:bg-red-50"><Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-red-500" /></button>}
            </div>
          </div>
          {hasChildren && isExpanded && renderTree(cat.id, depth + 1)}
        </div>
      );
    });
  };

  const handleCreate = async () => {
    if (!form.name) { toast.error('Name is required'); return; }
    setSaving(true);
    const res = await api.post('/api/asset-categories', { name: form.name, code: form.code, description: form.description, parentId: form.parentId || null, isActive: true });
    if (res.success) { toast.success('Category created'); setCreateOpen(false); setForm({ name: '', code: '', description: '', parentId: '' }); fetchCategories(); }
    else toast.error(res.error || 'Failed to create category');
    setSaving(false);
  };

  const handleEdit = async () => {
    if (!selectedCat) return;
    setSaving(true);
    const res = await api.put(`/api/asset-categories/${selectedCat.id}`, { name: form.name, code: form.code, description: form.description, parentId: form.parentId || null });
    if (res.success) { toast.success('Category updated'); setEditOpen(false); setSelectedCat(null); fetchCategories(); }
    else toast.error(res.error || 'Failed to update category');
    setSaving(false);
  };

  const rootCategories = getChildren(null);
  const totalItems = categories.reduce((sum: number, c: any) => sum + (c._count?.assets ?? 0), 0);

  if (loading) return <div className="p-6 lg:p-8"><LoadingSkeleton /></div>;

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory Categories</h1>
          <p className="text-muted-foreground text-sm mt-1">{categories.length} categories · {totalItems} total items</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative min-w-[200px] max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search categories..." value={searchText} onChange={e => setSearchText(e.target.value)} className="pl-9" />
          </div>
          {(hasPermission('inventory.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-1.5" />New Category</Button>}
        </div>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-2">
          {rootCategories.length === 0 ? (
            <EmptyState icon={FolderOpen} title="No categories yet" description="Create your first category to start organizing inventory items." />
          ) : (
            renderTree(null)
          )}
        </CardContent>
      </Card>

      {/* Create Dialog */}
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">Create Category</h2><p className="text-sm text-muted-foreground">Add a new inventory category to the hierarchy.</p></div>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Category Name *</Label><Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g., Electrical Components" /></div>
            <div className="space-y-2"><Label>Code</Label><Input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} placeholder="e.g., ELEC" /></div>
            <div className="space-y-2"><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Category description..." rows={2} /></div>
            <div className="space-y-2">
              <Label>Parent Category</Label>
              <AsyncSearchableSelect
                value={form.parentId}
                onValueChange={(v) => setForm(f => ({ ...f, parentId: v }))}
                fetchOptions={async () => {
                  const res = await api.get('/api/asset-categories');
                  if (res.success && res.data) {
                    const cats = Array.isArray(res.data) ? res.data : (res.data.categories || []);
                    return cats.map((c: any) => ({
                      value: c.id,
                      label: c.name + (c.code ? ` (${c.code})` : ''),
                    }));
                  }
                  return [];
                }}
                placeholder="None (root category)"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 text-white">{saving ? 'Creating...' : 'Create Category'}</Button>
          </div>
        
      </ResponsiveDialog>

      {/* Edit Dialog */}
      <ResponsiveDialog open={editOpen} onOpenChange={setEditOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">Edit Category</h2><p className="text-sm text-muted-foreground">Update category details.</p></div>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Category Name *</Label><Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Code</Label><Input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={2} /></div>
            <div className="space-y-2">
              <Label>Parent Category</Label>
              <AsyncSearchableSelect
                value={form.parentId}
                onValueChange={(v) => setForm(f => ({ ...f, parentId: v }))}
                fetchOptions={async () => {
                  const res = await api.get('/api/asset-categories');
                  if (res.success && res.data) {
                    const cats = Array.isArray(res.data) ? res.data : (res.data.categories || []);
                    return cats.filter((c: any) => c.id !== selectedCat?.id).map((c: any) => ({
                      value: c.id,
                      label: c.name + (c.code ? ` (${c.code})` : ''),
                    }));
                  }
                  return [];
                }}
                deps={[selectedCat]}
                placeholder="None (root)"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={handleEdit} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 text-white">{saving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        
      </ResponsiveDialog>
    </div>
  );
}
export function InventoryLocationsPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [locations, setLocations] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [assigning, setAssigning] = useState<any | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [readinessOpen,setReadinessOpen]=useState(false);
  const [readiness,setReadiness]=useState<any>(null);
  const [readinessError,setReadinessError]=useState<string|null>(null);
  const [readinessFilter,setReadinessFilter]=useState('needs_review');
  const [readinessSearch,setReadinessSearch]=useState('');
  const [readinessPage,setReadinessPage]=useState(1);
  const [readinessReload,setReadinessReload]=useState(0);
  const readinessLabels:Record<string,string>={allocation_mismatch:'Allocation mismatch',invalid_quantity:'Invalid recorded quantity',missing_location:'No registered location',unconfirmed_location:'Unconfirmed location ownership',foreign_location:'Different plant ownership',inactive_location:'Inactive location',inactive_item:'Inactive item',book_ready:'Book balance aligned'};
  useEffect(()=>{
    if(!readinessOpen)return;
    let cancelled=false;
    setReadiness(null);setReadinessError(null);
    api.get<any>('/api/inventory/locations/allocation-readiness?status='+encodeURIComponent(readinessFilter)+'&search='+encodeURIComponent(readinessSearch)+'&page='+readinessPage).then(res=>{
      if(cancelled)return;
      if(res.success)setReadiness(res.data);else setReadinessError(res.error||'Could not load allocation review');
    }).catch(()=>{if(!cancelled)setReadinessError('Could not load allocation review');});
    return ()=>{cancelled=true;};
  },[readinessOpen,readinessFilter,readinessSearch,readinessPage,readinessReload]);
  const [ledgerLocation,setLedgerLocation]=useState<{id:string;name:string}|null>(null);
  const [ledger,setLedger]=useState<any>(null);
  const [ledgerError,setLedgerError]=useState<string|null>(null);
  const [itemPage,setItemPage]=useState(1);
  const [eventPage,setEventPage]=useState(1);
  const [ledgerReload,setLedgerReload]=useState(0);
  const [retiring,setRetiring]=useState<any>(null),[retireReason,setRetireReason]=useState(''),[retireBusy,setRetireBusy]=useState(false);
  useEffect(()=>{
    if(!ledgerLocation)return;
    let cancelled=false;
    setLedger(null);setLedgerError(null);
    api.get<any>('/api/inventory/locations/'+encodeURIComponent(ledgerLocation.id)+'/ledger?itemPage='+itemPage+'&eventPage='+eventPage).then(res=>{
      if(cancelled)return;
      if(res.success)setLedger(res.data);else setLedgerError(res.error||'Could not load balance journal');
    }).catch(()=>{if(!cancelled)setLedgerError('Could not load balance journal');});
    return ()=>{cancelled=true;};
  },[ledgerLocation,itemPage,eventPage,ledgerReload]);
  const emptyForm={code:'',name:'',type:'warehouse',address:'',plantId:''};
  const [form, setForm] = useState(emptyForm);

  const locationTypes = ['warehouse','storeroom','tool_crib','site','staging','production','picking','receiving'];

  const fetchLocations = useCallback(async () => {
    try {
      const res = await api.get<any>('/api/inventory/locations');
      if (res.success) {
        setLocations(res.data || []);
        setKpis(res.kpis || {});setLoadError(null);
      } else {setLocations([]);setKpis({});setLoadError(res.error||'Could not load locations');}
    } catch {setLocations([]);setKpis({});setLoadError('Could not load locations');} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchLocations(); }, [fetchLocations]);

  const filtered = locations.filter((l: any) => {
    const matchSearch = l.code.toLowerCase().includes(search.toLowerCase()) || l.name.toLowerCase().includes(search.toLowerCase()) || (l.address || '').toLowerCase().includes(search.toLowerCase());
    const matchType = filterType === 'all' || l.type === filterType;
    const matchStatus = filterStatus === 'all' || (filterStatus === 'active' ? l.isActive : !l.isActive);
    return matchSearch && matchType && matchStatus;
  });

  const kpiCards = [
    { label: 'Total Locations', value: kpis.total || 0, icon: MapPin, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Active', value: kpis.active || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Inactive', value: kpis.inactive || 0, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Empty', value: locations.filter((l: any) => (l.allocationCount ?? l._count?.items ?? 0) === 0).length, icon: Box, color: 'text-violet-600 bg-violet-50 dark:bg-violet-900/30 dark:text-violet-400' },
  ];

  const handleCreate = async () => {
    if (!form.code || !form.name || !form.type || !form.plantId) { toast.error('Select a plant and fill required fields'); return; }
    if(assigning&&!await showConfirm({title:'Confirm physical plant ownership',description:'Confirm this storage location belongs to the selected plant. Existing stock is not moved or adjusted.',confirmLabel:'Confirm ownership'}))return;
    setCreating(true);
    try {
      const res = assigning?await api.put('/api/inventory/locations/'+assigning.id,{plantId:form.plantId,confirmOwnership:true}):await api.post('/api/inventory/locations',form);
      if (res.success) { toast.success(assigning?'Plant ownership confirmed':`Location ${form.code} created successfully`); setCreateOpen(false);setAssigning(null);setForm(emptyForm);fetchLocations(); }
      else toast.error(res.error || 'Failed to create location');
    } catch { toast.error('Failed to create location'); } finally { setCreating(false); }
  };

  const retireAllocation=async()=>{
    if(!retiring||!ledgerLocation||retireReason.trim().length<5)return;
    setRetireBusy(true);
    try{const r=await api.post('/api/inventory/locations/'+ledgerLocation.id+'/retire-allocation',{itemId:retiring.id,confirmEmpty:true,reason:retireReason});if(r.success){toast.success('Empty secondary allocation retired');setRetiring(null);setLedgerReload(n=>n+1);setReadinessReload(n=>n+1);fetchLocations();}else toast.error(r.error||'Could not retire allocation');}catch{toast.error('Could not retire allocation');}finally{setRetireBusy(false);}
  };
  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory Locations</h1>
          <p className="text-muted-foreground mt-1">Manage warehouse locations, bins, and storage areas</p>
        </div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>setReadinessOpen(open=>!open)}>{readinessOpen?'Close allocation review':'Allocation review'}</Button>
        {(hasPermission('inventory_locations.create') || isAdmin()) && <Button onClick={() => {setAssigning(null);setForm(emptyForm);setCreateOpen(true);}} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />Add Location</Button>}</div>
      </div>
      {loadError&&<div role="alert" className="text-sm text-destructive">{loadError} <Button variant="link" onClick={fetchLocations}>Retry</Button></div>}
      {kpis.unassigned>0&&<div className="rounded-lg border bg-muted/30 p-3 text-sm">{kpis.unassigned} legacy location(s) need confirmed plant ownership. Verify physically before assigning; existing balances will not change.</div>}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search locations..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterType} onValueChange={setFilterType}><SelectTrigger className="w-full sm:w-40"><SelectValue placeholder="Type" /></SelectTrigger><SelectContent>{locationTypes.map(t => <SelectItem key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</SelectItem>)}</SelectContent></Select>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-36"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem></SelectContent></Select>
      </div>
      {readinessOpen&&<Card className="border-border shadow-sm"><CardContent className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap justify-between items-center gap-2"><div><h2 className="text-lg font-semibold">Location allocation review</h2><p className="text-sm text-muted-foreground">Review recorded quantities and missing or inconsistent locations. Book alignment does not certify physical stock.</p></div><Button size="sm" variant="outline" onClick={()=>setReadinessReload(n=>n+1)}>Refresh review</Button></div>
        <div className="flex flex-wrap items-center gap-2"><Input className="w-full sm:max-w-xs" placeholder="Search item code or name" value={readinessSearch} onChange={e=>{setReadinessSearch(e.target.value);setReadinessPage(1);}}/><Select value={readinessFilter} onValueChange={v=>{setReadinessFilter(v);setReadinessPage(1);}}><SelectTrigger className="w-full sm:w-64"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="needs_review">Needs review</SelectItem><SelectItem value="all">All items</SelectItem>{Object.entries(readinessLabels).map(([value,label])=><SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
        {readinessError?<div role="alert" className="text-sm text-destructive">{readinessError}</div>:!readiness?<div className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>Checking allocation records…</div>:<>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{[['Recorded items',readiness.total],['Book-aligned',readiness.ready],['Needs review',readiness.needsReview]].map(([label,value])=><div className="rounded-lg border p-3" key={label}><div className="text-xs text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{value}</div></div>)}</div>
          <div className="overflow-auto rounded border"><Table><TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Plant</TableHead><TableHead>Location</TableHead><TableHead className="text-right">Available</TableHead><TableHead>Review status</TableHead></TableRow></TableHeader><TableBody>
          {readiness.items.length===0?<TableRow><TableCell colSpan={5}>No items match this filter.</TableCell></TableRow>:readiness.items.map((item:any)=><TableRow key={item.id}><TableCell><div className="font-medium">{item.name}</div><div className="text-xs text-muted-foreground font-mono">{item.itemCode}</div></TableCell><TableCell>{item.plantName}</TableCell><TableCell>{item.locationName||(item.locationId?'Needs ownership review':'Unassigned')}</TableCell><TableCell className="text-right tabular-nums">{item.availableQty===null?'Review required':item.availableQty+' '+item.unitOfMeasure}</TableCell><TableCell><Badge variant="outline" className="whitespace-normal">{readinessLabels[item.status]||'Review required'}</Badge></TableCell></TableRow>)}
          </TableBody></Table></div><div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{readiness.matching} matching items</span><div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={readinessPage<=1} onClick={()=>setReadinessPage(p=>p-1)}>Previous</Button><span>{readinessPage} / {Math.max(1,Math.ceil(readiness.matching/readiness.pageSize))}</span><Button variant="outline" size="sm" disabled={readinessPage*readiness.pageSize>=readiness.matching} onClick={()=>setReadinessPage(p=>p+1)}>Next</Button></div></div>
          <p className="text-xs text-muted-foreground">Confirm unowned locations here and missing item assignments on the Inventory page after physical review. Do not use stock adjustments to conceal allocation discrepancies. Use Inventory Transfers to distribute or consolidate stock within the same plant.</p>
        </>}
      </CardContent></Card>}
      {ledgerLocation&&<Card className="border-border shadow-sm"><CardContent className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold">{ledgerLocation.name} — Stock balances</h2><p className="text-sm text-muted-foreground">Recorded available quantities and outstanding reservations, not witnessed physical counts. The primary location supplies existing repairs, purchases and direct stock operations.</p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={()=>setLedgerReload(n=>n+1)}>Refresh</Button><Button variant="outline" size="sm" onClick={()=>{setLedgerLocation(null);setLedger(null);}}>Close balances</Button></div></div>
        {ledgerError?<div role="alert" className="text-sm text-destructive">{ledgerError}</div>:!ledger?<div className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>Loading balance journal…</div>:<>
          {ledger.reconciliationRequired&&<div role="alert" className="rounded border border-amber-300 p-3 text-sm">Location or assignments require reconciliation. Do not treat these quantities as verified physical stock.</div>}
          <div className="overflow-auto rounded border"><Table><TableHeader><TableRow><TableHead>Item code</TableHead><TableHead>Item</TableHead><TableHead className="text-right">Available</TableHead><TableHead className="text-right">Reserved</TableHead><TableHead>Unit</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>
          {ledger.items.length===0?<TableRow><TableCell colSpan={6}>No registered items in this location.</TableCell></TableRow>:ledger.items.map((item:any)=><TableRow key={item.id}><TableCell className="font-mono">{item.itemCode}</TableCell><TableCell>{item.name}{item.primary&&<div className="text-xs text-muted-foreground">Primary</div>}{item.transferHeldQuantity>0&&<div className="text-xs text-muted-foreground">Transfer hold: {item.transferHeldQuantity}</div>}{item.inTransitQuantity>0&&<div className="text-xs text-muted-foreground">Dispatched: {item.inTransitQuantity} (excluded from available)</div>}</TableCell><TableCell className="text-right tabular-nums">{item.quantityValid?item.currentStock:'Review required'}</TableCell><TableCell className="text-right tabular-nums">{item.quantityValid?item.reservedQuantity:'Review required'}</TableCell><TableCell>{item.unitOfMeasure}</TableCell><TableCell>{item.isActive?'Active':'Inactive'}{!item.primary&&item.quantityValid&&item.currentStock===0&&item.reservedQuantity===0&&item.transferHeldQuantity===0&&(hasPermission('inventory.manage')||isAdmin())&&<div><Button size="sm" variant="outline" onClick={()=>{setRetiring(item);setRetireReason('');}}>Retire empty allocation</Button></div>}</TableCell></TableRow>)}
          </TableBody></Table></div>
          <div className="flex items-center justify-between gap-2 text-sm"><span>{ledger.itemCount} registered items</span><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={itemPage<=1} onClick={()=>setItemPage(p=>p-1)}>Previous</Button><span>{itemPage} / {Math.max(1,Math.ceil(ledger.itemCount/ledger.pageSize))}</span><Button size="sm" variant="outline" disabled={itemPage*ledger.pageSize>=ledger.itemCount} onClick={()=>setItemPage(p=>p+1)}>Next</Button></div></div>
          <div><h3 className="font-semibold">Book balance change journal</h3><p className="text-xs text-muted-foreground">Opening snapshots reflect existing records at migration; changes are captured with their database transaction. A dash means no record in this location, not a physical stock issue or receipt. Earlier movements are not reconstructed.</p></div>
          <div className="overflow-auto rounded border"><Table><TableHeader><TableRow><TableHead>Recorded</TableHead><TableHead>Item code</TableHead><TableHead>Event</TableHead><TableHead className="text-right">Before</TableHead><TableHead className="text-right">After</TableHead></TableRow></TableHeader><TableBody>
          {ledger.events.length===0?<TableRow><TableCell colSpan={5}>No journal events recorded.</TableCell></TableRow>:ledger.events.map((event:any)=><TableRow key={event.id}><TableCell className="whitespace-nowrap">{new Date(event.createdAt).toLocaleString()}</TableCell><TableCell className="font-mono">{event.itemCode}</TableCell><TableCell className="capitalize">{event.eventType.replaceAll('_',' ')}</TableCell><TableCell className="text-right tabular-nums">{event.quantityBefore===null?'—':event.quantityBefore+' '+(event.unitBefore||'')}</TableCell><TableCell className="text-right tabular-nums">{event.quantityAfter===null?'—':event.quantityAfter+' '+(event.unitAfter||'')}</TableCell></TableRow>)}
          </TableBody></Table></div>
          <div className="flex items-center justify-between gap-2 text-sm"><span>{ledger.eventCount} recorded events</span><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={eventPage<=1} onClick={()=>setEventPage(p=>p-1)}>Previous</Button><span>{eventPage} / {Math.max(1,Math.ceil(ledger.eventCount/ledger.pageSize))}</span><Button size="sm" variant="outline" disabled={eventPage*ledger.pageSize>=ledger.eventCount} onClick={()=>setEventPage(p=>p+1)}>Next</Button></div></div>
        </>}
      </CardContent></Card>}
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Plant ownership</TableHead><TableHead className="hidden sm:table-cell">Type</TableHead><TableHead className="hidden md:table-cell">Address</TableHead><TableHead>Status</TableHead><TableHead className="hidden lg:table-cell text-right">Items</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={7} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="h-48"><EmptyState icon={MapPin} title="No locations found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map((l: any) => (
              <TableRow key={l.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-sm font-medium">{l.code}</TableCell>
                <TableCell className="font-medium">{l.name}<div>{l.plantId&&<Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={()=>{setLedger(null);setLedgerError(null);setItemPage(1);setEventPage(1);setLedgerLocation({id:l.id,name:l.name});}}>View balances</Button>}</div></TableCell>
                <TableCell>{l.plant?.name||<div className="flex flex-wrap items-center gap-1"><Badge variant="outline">Needs review</Badge>{(hasPermission('inventory_locations.update')||isAdmin())&&<Button size="sm" variant="outline" onClick={()=>{setAssigning(l);setForm({code:l.code,name:l.name,type:l.type,address:l.address||'',plantId:''});setCreateOpen(true);}}>Confirm plant</Button>}</div>}</TableCell>
                <TableCell className="hidden sm:table-cell"><Badge variant="outline" className="capitalize">{(l.type || '').replace('_', ' ')}</Badge></TableCell>
                <TableCell className="hidden md:table-cell text-muted-foreground">{l.address || '-'}</TableCell>
                <TableCell><Badge variant="outline" className={l.isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}>{l.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge></TableCell>
                <TableCell className="hidden lg:table-cell text-right font-medium">{l.allocationCount ?? l._count?.items ?? 0}</TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">{assigning?'Confirm location plant':'Add New Location'}</h2><p className="text-sm text-muted-foreground">{assigning?'Review the existing physical location before confirming ownership.':'Register a storage location under its owning plant.'}</p></div>
          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2"><Label>Code *</Label><Input disabled={!!assigning} placeholder="WH-A1" value={form.code} onChange={e=>setForm({...form,code:e.target.value})}/></div>
              <div className="space-y-2"><Label>Name *</Label><Input disabled={!!assigning} placeholder="Warehouse A" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></div>
            </div>
            <div className="space-y-2"><Label>Owning plant *</Label><AsyncSearchableSelect value={form.plantId} onValueChange={v=>setForm({...form,plantId:v})} fetchOptions={async()=>{const res=await api.get('/api/plants');return (res.success&&Array.isArray(res.data)?res.data:[]).map((p:any)=>({value:p.id,label:p.name}));}} placeholder="Select plant..."/></div>
            <div className="space-y-2"><Label>Type *</Label><Select disabled={!!assigning} value={form.type} onValueChange={v=>setForm({...form,type:v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{locationTypes.map(t=><SelectItem key={t} value={t}>{t.replaceAll('_',' ')}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Address</Label><Input disabled={!!assigning} value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating?'Saving...':assigning?'Confirm ownership':'Create Location'}</Button>
          </div>
        
      </ResponsiveDialog>
      <ResponsiveDialog open={!!retiring} onOpenChange={v=>{if(!v&&!retireBusy)setRetiring(null);}}>
        {retiring&&<div className="space-y-3"><h2 className="text-lg font-semibold">Retire empty secondary allocation</h2><p className="text-sm text-muted-foreground">{retiring.itemCode} — {retiring.name}. This removes only a zero-balance secondary assignment, retains the journal and does not change total stock. Confirm there is no physical stock or outstanding custody here.</p><Label>Reason *</Label><Textarea value={retireReason} onChange={e=>setRetireReason(e.target.value)} placeholder="Physical store review and reason"/><div className="flex justify-end gap-2"><Button variant="outline" disabled={retireBusy} onClick={()=>setRetiring(null)}>Cancel</Button><Button disabled={retireBusy||retireReason.trim().length<5} onClick={retireAllocation}>Confirm empty allocation</Button></div></div>}
      </ResponsiveDialog>
    </div>
  );
}
export function InventoryTransactionsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<string>('all');

  useEffect(() => {
    api.get<any[]>('/api/inventory').then(res => {
      if (res.success && res.data) setItems(res.data);
      setLoading(false);
    });
  }, []);

  const allTransactions = items.flatMap(item =>
    (item.stockMovements || []).map((m: any) => ({ ...m, itemName: item.name, itemCode: item.itemCode }))
  ).sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());

  const filtered = filterType === 'all' ? allTransactions : allTransactions.filter(t => t.type === filterType);
  const totalTransactions = allTransactions.length;
  const received = allTransactions.filter(t => t.type === 'received' || t.type === 'in').length;
  const issued = allTransactions.filter(t => t.type === 'issued' || t.type === 'out').length;
  const adjustments = allTransactions.filter(t => t.type === 'adjustment').length;

  const summaryCards = [
    { label: 'Total Transactions', value: totalTransactions, icon: ArrowRightLeft, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Items Received', value: received, icon: Download, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Items Issued', value: issued, icon: Package, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Adjustments', value: adjustments, icon: ArrowUpDown, color: 'text-violet-600 bg-violet-50 dark:bg-violet-900/30 dark:text-violet-400' },
  ];

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Inventory Transactions</h1><p className="text-muted-foreground mt-1">View complete transaction history for all inventory movements</p></div>
        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="w-full sm:w-40"><SelectValue placeholder="Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="received">Received</SelectItem>
            <SelectItem value="issued">Issued</SelectItem>
            <SelectItem value="adjustment">Adjustment</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {loading ? <LoadingSkeleton /> : (<>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
          {summaryCards.map(k => { const I = k.icon; return (
            <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
          ); })}
        </div>
        <Card className="border-0 shadow-sm"><Table><TableHeader><TableRow><TableHead>Item</TableHead><TableHead className="hidden sm:table-cell">Code</TableHead><TableHead>Type</TableHead><TableHead>Quantity</TableHead><TableHead className="hidden md:table-cell">Reference</TableHead><TableHead className="hidden lg:table-cell">Date</TableHead></TableRow></TableHeader><TableBody>
          {filtered.length === 0 ? (
            <TableRow><TableCell colSpan={6} className="h-48"><EmptyState icon={ArrowRightLeft} title="No transactions found" description="Transactions will appear once inventory movements are recorded." /></TableCell></TableRow>
          ) : filtered.slice(0, 50).map((t, i) => (
            <TableRow key={i} className="hover:bg-muted/30">
              <TableCell className="font-medium">{t.itemName}</TableCell>
              <TableCell className="font-mono text-xs hidden sm:table-cell">{t.itemCode}</TableCell>
              <TableCell><Badge variant="outline" className={t.type === 'received' || t.type === 'in' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : t.type === 'issued' || t.type === 'out' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-sky-50 text-sky-700 border-sky-200'}>{(t.type || 'N/A').toUpperCase()}</Badge></TableCell>
              <TableCell className={t.type === 'issued' || t.type === 'out' ? 'text-red-600 font-medium' : 'text-emerald-600 font-medium'}>{t.type === 'issued' || t.type === 'out' ? '-' : '+'}{Math.abs(t.quantity || 0)}</TableCell>
              <TableCell className="text-xs text-muted-foreground hidden md:table-cell">{t.reference || '-'}</TableCell>
              <TableCell className="text-xs text-muted-foreground hidden lg:table-cell">{formatDate(t.createdAt || t.date)}</TableCell>
            </TableRow>
          ))}
        </TableBody></Table></Card>
      </>)}
    </div>
  );
}
export function InventoryAdjustmentsPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ item: '', type: '', quantityBefore: '', quantityAfter: '', reason: '' });
  const [countLocation,setCountLocation]=useState('');const [countItems,setCountItems]=useState<any[]>([]);const [countLocations,setCountLocations]=useState<any[]>([]);
  useEffect(()=>{if(createOpen)Promise.all([api.get<any>('/api/inventory'),api.get<any>('/api/inventory/locations')]).then(([i,l])=>{setCountItems(i.success?i.data||[]:[]);setCountLocations(l.success?l.data||[]:[]);}).catch(()=>{setCountItems([]);setCountLocations([]);});},[createOpen]);

  const adjTypes = ['gain', 'loss', 'correction', 'write_off', 'damage', 'return'];

  const fetchAdjustments = useCallback(async () => {
    try {
      const adjRes = await api.get<any>('/api/inventory/adjustments');
      if (adjRes.success) { setAdjustments(adjRes.data || []); setKpis(adjRes.kpis || {}); }
      else { setAdjustments([]); setKpis({}); toast.error(adjRes.error || 'Failed to load adjustments'); }
    } catch { setAdjustments([]); setKpis({}); toast.error('Failed to load adjustments'); } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchAdjustments(); }, [fetchAdjustments]);

  const fetchItemOptions = useCallback(async () => {
    const res = await api.get('/api/inventory?limit=500');
    const items = res.success ? (res.data || []) : [];
    return items.map((item: any) => ({ value: item.id, label: item.name + (item.itemCode ? ` (${item.itemCode})` : '') }));
  }, []);

  const adjStatusColors: Record<string, string> = { pending: 'bg-amber-50 text-amber-700 border-amber-200', approved: 'bg-emerald-50 text-emerald-700 border-emerald-200', rejected: 'bg-red-50 text-red-700 border-red-200' };

  const filtered = adjustments.filter((a: any) => {
    const matchSearch = a.adjustmentNumber.toLowerCase().includes(search.toLowerCase()) || (a.item?.name || '').toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || a.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const kpiCards = [
    { label: 'Total Adjustments', value: kpis.total || 0, icon: ArrowUpDown, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Pending Approval', value: kpis.pending || 0, icon: Clock, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Approved', value: kpis.approved || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Rejected', value: kpis.rejected || 0, icon: XCircle, color: 'text-red-600 bg-red-50 dark:bg-red-900/30 dark:text-red-400' },
  ];

  const handleCreate = async () => {
    if (!form.item || !form.type || !form.reason.trim() || !form.quantityBefore.trim() || !form.quantityAfter.trim()) { toast.error('Please fill in all required fields'); return; }
    if(countItems.find(i=>i.id===form.item)?.locationId&&!countLocation){toast.error('Select the counted location');return;}
    const expectedStock = Number(form.quantityBefore), countedStock = Number(form.quantityAfter);
    if (!Number.isFinite(expectedStock) || !Number.isFinite(countedStock) || expectedStock < 0 || countedStock < 0 || expectedStock === countedStock) { toast.error('Enter two different non-negative quantities'); return; }
    setCreating(true);
    try {
      const res = await api.post('/api/inventory/adjustments', {
        itemId: form.item, type: form.type, expectedStock, countedStock, reason: form.reason,...(countLocation?{locationId:countLocation}:{}),
      });
      if (res.success) { toast.success('Adjustment created successfully'); setCreateOpen(false);setCountLocation(''); setForm({ item: '', type: '', quantityBefore: '', quantityAfter: '', reason: '' }); fetchAdjustments(); }
      else toast.error(res.error || 'Failed to create adjustment');
    } catch { toast.error('Failed to create adjustment'); } finally { setCreating(false); }
  };

  const handleAction = async (id: string, action: 'approve' | 'reject') => {
    try {
      const res = await api.put(`/api/inventory/adjustments/${id}`, { action });
      if (res.success) { toast.success(`Adjustment ${action}d`); fetchAdjustments(); }
      else toast.error(res.error || `Failed to ${action}`);
    } catch { toast.error(`Failed to ${action}`); }
  };

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Inventory Adjustments</h1><p className="text-muted-foreground mt-1">Record stock adjustments, write-offs, and corrections</p></div>
        {(hasPermission('inventory_adjustments.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />New Adjustment</Button>}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search adjustments..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-40"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="pending">Pending</SelectItem><SelectItem value="approved">Approved</SelectItem><SelectItem value="rejected">Rejected</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>Adj #</TableHead><TableHead>Item</TableHead><TableHead className="hidden sm:table-cell">Type</TableHead><TableHead className="hidden sm:table-cell">Qty Change</TableHead><TableHead className="hidden md:table-cell">Reason</TableHead><TableHead>Status</TableHead><TableHead className="hidden lg:table-cell">Created By</TableHead><TableHead className="hidden lg:table-cell">Date</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={9} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="h-48"><EmptyState icon={ArrowUpDown} title="No adjustments found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map(a => (
              <TableRow key={a.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-sm font-medium">{a.adjustmentNumber}</TableCell>
                <TableCell className="font-medium">{a.item?.name || '-'}{a.countLocationName&&<div className="text-xs text-muted-foreground">{a.countLocationName}</div>}</TableCell>
                <TableCell className="hidden sm:table-cell"><Badge variant="outline" className="capitalize">{a.type?.replace('_', ' ')}</Badge></TableCell>
                <TableCell className="hidden sm:table-cell font-medium">{a.expectedStock == null || a.countedStock == null ? 'Legacy — review' : (a.countedStock > a.expectedStock ? '+' : '-') + a.quantity}</TableCell>
                <TableCell className="hidden md:table-cell text-xs text-muted-foreground max-w-[200px] truncate">{a.reason}</TableCell>
                <TableCell><Badge variant="outline" className={adjStatusColors[a.status]}>{a.status?.replace('_', ' ').toUpperCase()}</Badge></TableCell>
                <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">{a.createdBy?.fullName || '-'}</TableCell>
                <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">{formatDate(a.createdAt)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {a.status === 'pending' && (hasPermission('inventory_adjustments.approve') || isAdmin()) && <>
                    <Button size="sm" variant="outline" className="h-7 text-xs mr-1" disabled={a.expectedStock == null || a.countedStock == null || !a.expectedItemUpdatedAt} onClick={() => handleAction(a.id, 'approve')}>Approve</Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600" onClick={() => handleAction(a.id, 'reject')}>Reject</Button>
                  </>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">New Inventory Adjustment</h2><p className="text-sm text-muted-foreground">Record a stock adjustment for an inventory item.</p></div>
          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Item *</Label><AsyncSearchableSelect value={form.item} onValueChange={v => {setCountLocation('');setForm({ ...form, item: v,quantityBefore:'',quantityAfter:'' });}} fetchOptions={fetchItemOptions} placeholder="Search item..." /></div>
              <div className="space-y-2"><Label>Counted location</Label><SearchableSelect value={countLocation} onValueChange={v=>{setCountLocation(v);setForm(prev=>({...prev,quantityBefore:String(countItems.find(i=>i.id===prev.item)?.stockAllocations?.find((b:any)=>b.locationId===v)?.availableQty??''),quantityAfter:''}));}} options={(countItems.find(i=>i.id===form.item)?.stockAllocations||[]).filter((b:any)=>b.locationId&&countLocations.some(l=>l.id===b.locationId&&l.isActive)).map((b:any)=>({value:b.locationId,label:(countLocations.find(l=>l.id===b.locationId)?.name||b.locationId)+' — '+b.availableQty+' available'}))} placeholder="Select storage location"/><p className="text-xs text-muted-foreground">Unassigned legacy items require aggregate review. Existing location counts affect only the chosen bucket.</p></div>
            </div>
            <div className="space-y-2"><Label>Adjustment Type *</Label><Select value={form.type} onValueChange={v => setForm({ ...form, type: v })}><SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger><SelectContent>{adjTypes.map(t => <SelectItem key={t} value={t}>{t.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase())}</SelectItem>)}</SelectContent></Select></div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Current system quantity *</Label><Input type="number" placeholder="100" value={form.quantityBefore} onChange={e => setForm({ ...form, quantityBefore: e.target.value })} /></div>
              <div className="space-y-2"><Label>Physically counted quantity *</Label><Input type="number" placeholder="95" value={form.quantityAfter} onChange={e => setForm({ ...form, quantityAfter: e.target.value })} /></div>
            </div>
            <div className="space-y-2"><Label>Reason *</Label><Textarea placeholder="Describe the reason for this adjustment..." value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} rows={3} /></div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button disabled={creating} onClick={handleCreate} className="bg-emerald-600 hover:bg-emerald-700 text-white">Submit Adjustment</Button>
          </div>
        
      </ResponsiveDialog>
    </div>
  );
}
export function InventoryRequestsPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [reservationLocations,setReservationLocations]=useState<Record<string,string>>({});const [storeLocations,setStoreLocations]=useState<any[]>([]);
  const [custody,setCustody]=useState<{request:any;action:'reserve'|'issue'|'release'}|null>(null);
  const [lineId,setLineId]=useState('');const [issueQty,setIssueQty]=useState('');const [custodyNote,setCustodyNote]=useState('');const [custodyBusy,setCustodyBusy]=useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [form, setForm] = useState({ item: '', quantity: '', priority: '', description: '', notes: '' });

  const fetchRequests = useCallback(async () => {
    try {
      const [reqRes, itemRes] = await Promise.all([
        api.get<any>('/api/inventory/requests'),
        api.get<any>('/api/inventory'),
      ]);
      if (reqRes.success) { setRequests(reqRes.data || []); setKpis(reqRes.kpis || {}); } else { setRequests([]); setKpis({}); toast.error(reqRes.error || 'Could not load requests'); }
      if (itemRes.success) setInventoryItems(itemRes.data || []);
    } catch { setRequests([]); setKpis({}); toast.error('Could not load requests'); } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  const reqStatusColors: Record<string, string> = { pending: 'bg-amber-50 text-amber-700 border-amber-200', approved: 'bg-emerald-50 text-emerald-700 border-emerald-200', partially_fulfilled: 'bg-sky-50 text-sky-700 border-sky-200', fulfilled: 'bg-teal-50 text-teal-700 border-teal-200', rejected: 'bg-red-50 text-red-700 border-red-200' };

  const filtered = requests.filter((r: any) => {
    const matchSearch = r.requestNumber?.toLowerCase().includes(search.toLowerCase()) || r.title?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || r.status === filterStatus;
    const matchPriority = filterPriority === 'all' || r.priority === filterPriority;
    return matchSearch && matchStatus && matchPriority;
  });

  const kpiCards = [
    { label: 'Total Requests', value: kpis.total || 0, icon: FileText, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Pending', value: kpis.pending || 0, icon: Clock, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Approved', value: kpis.approved || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Fulfilled', value: kpis.fulfilled || 0, icon: Check, color: 'text-teal-600 bg-teal-50 dark:bg-teal-900/30 dark:text-teal-400' },
  ];

  const handleCreate = async () => {
    if (!form.item || !form.quantity || !form.priority) { toast.error('Please fill in all required fields'); return; }
    const quantity = Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) { toast.error('Enter a positive quantity'); return; }
    setCreating(true);
    try {
      const selectedItem = inventoryItems.find((i: any) => i.id === form.item);
      const res = await api.post('/api/inventory/requests', {
        title: selectedItem?.name || form.item,
        description: form.description || null,
        priority: form.priority,
        items: [{ itemId: form.item, quantity }],
        notes: form.notes || null,
      });
      if (res.success) { toast.success('Request created successfully'); setCreateOpen(false); setForm({ item: '', quantity: '', priority: '', description: '', notes: '' }); fetchRequests(); }
      else toast.error(res.error || 'Failed to create request');
    } catch { toast.error('Failed to create request'); } finally { setCreating(false); }
  };

  const handleRequestAction = async (id: string, action: 'approve' | 'reject') => {
    try {
      const res = await api.post(`/api/inventory/requests/${id}/${action}`, {});
      if (res.success) {
        toast.success(`Request ${action === 'approve' ? 'approved' : 'rejected'}`);
        fetchRequests();
      } else toast.error(res.error || `Failed to ${action} request`);
    } catch { toast.error(`Failed to ${action} request`); }
  };

  const openCustody=(request:any,action:'reserve'|'issue'|'release')=>{setLineId('');setIssueQty('');setCustodyNote('');setReservationLocations({});setStoreLocations([]);setCustody({request,action});api.get<any>('/api/inventory/locations').then(res=>setStoreLocations(res.success?res.data||[]:[])).catch(()=>setStoreLocations([]));};
  const commitCustody=async()=>{
    if(!custody||custodyBusy)return;
    if(custody.action==='reserve'&&custody.request.items.some((line:any)=>!reservationLocations[line.id])){toast.error('Choose a reservation location for every line');return;}
    const quantity=Number(issueQty);
    if(custody.action==='issue'&&(!lineId||!Number.isFinite(quantity)||quantity<=0)){toast.error('Select a line and enter a positive quantity');return;}
    if(custody.action==='release'&&!custodyNote.trim()){toast.error('Enter the release reason');return;}
    setCustodyBusy(true);
    try{
      const res=await api.post('/api/inventory/requests/'+custody.request.id+'/custody',{action:custody.action,expectedVersion:custody.request.custodyVersion,confirmed:true,lineId,quantity,notes:custodyNote,...(custody.action==='reserve'?{locations:reservationLocations}:{})});
      if(res.success){toast.success('Store custody recorded');setCustody(null);await fetchRequests();}
      else{toast.error(res.error||'Could not record custody');setCustody(null);await fetchRequests();}
    }catch{toast.error('Could not record custody; refresh before retrying');setCustody(null);await fetchRequests();}finally{setCustodyBusy(false);}
  };

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Inventory Requests</h1><p className="text-muted-foreground mt-1">Submit material requests. Approval authorizes; reserve available quantities, then confirm physical handover or release unused holds.</p></div>
        {(hasPermission('material_requisitions.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />New Request</Button>}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search requests..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-44"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="pending">Pending</SelectItem><SelectItem value="approved">Approved</SelectItem><SelectItem value="partially_fulfilled">Partial</SelectItem><SelectItem value="fulfilled">Fulfilled</SelectItem><SelectItem value="rejected">Rejected</SelectItem><SelectItem value="closed">Closed / released</SelectItem></SelectContent></Select>
        <Select value={filterPriority} onValueChange={setFilterPriority}><SelectTrigger className="w-36"><SelectValue placeholder="Priority" /></SelectTrigger><SelectContent><SelectItem value="all">All Priority</SelectItem><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>Req #</TableHead><TableHead>Title</TableHead><TableHead className="hidden sm:table-cell">Items</TableHead><TableHead className="hidden sm:table-cell">Requested By</TableHead><TableHead>Priority</TableHead><TableHead>Status</TableHead><TableHead className="hidden lg:table-cell">Date</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={8} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="h-48"><EmptyState icon={FileText} title="No requests found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map((r: any) => (
              <TableRow key={r.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-sm font-medium">{r.requestNumber}</TableCell>
                <TableCell className="font-medium">{r.title}</TableCell>
                <TableCell className="hidden sm:table-cell">{r.items?.length || 0}</TableCell>
                <TableCell className="hidden sm:table-cell text-muted-foreground">{r.requestedBy?.fullName || '-'}</TableCell>
                <TableCell><PriorityBadge priority={r.priority} /></TableCell>
                <TableCell><Badge variant="outline" className={reqStatusColors[r.status]}>{r.status?.replace(/_/g, ' ').toUpperCase()}</Badge>{r.items?.some((line:any)=>line.quantityReserved>0)&&<div className="text-xs text-muted-foreground mt-1">Reservation active</div>}</TableCell>
                <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {r.status === 'pending' && r.plantId && (hasPermission('material_requisitions.approve') || isAdmin()) && <Button size="sm" variant="outline" className="h-7 text-xs mr-1" onClick={() => handleRequestAction(r.id, 'approve')}>Approve</Button>}
                  {r.status === 'pending' && r.plantId && (hasPermission('material_requisitions.reject') || isAdmin()) && <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600" onClick={() => handleRequestAction(r.id, 'reject')}>Reject</Button>}
                  {r.status==='approved'&&!r.reservationStartedAt&&r.plantId&&(hasPermission('inventory.reserve')||isAdmin())&&<Button size="sm" variant="outline" onClick={()=>openCustody(r,'reserve')}>Reserve</Button>}
                  {r.items?.some((line:any)=>line.quantityReserved>0)&&<div className="flex flex-wrap justify-end gap-1">{(hasPermission('material_requisitions.issue')||isAdmin())&&<Button size="sm" variant="outline" onClick={()=>openCustody(r,'issue')}>Issue</Button>}{(hasPermission('inventory.reserve')||isAdmin())&&<Button size="sm" variant="outline" onClick={()=>openCustody(r,'release')}>Release</Button>}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={!!custody} onOpenChange={open=>{if(!open&&!custodyBusy)setCustody(null);}}>
        {custody&&<div className="space-y-4">
          <div><h2 className="text-lg font-semibold capitalize">{custody.action} — {custody.request.requestNumber}</h2><p className="text-sm text-muted-foreground">{custody.action==='reserve'?'Confirm the full requested quantities are set aside at their registered locations. Available stock decreases.':custody.action==='issue'?'Confirm actual handover. Available stock was already debited when reserved.':'Confirm the outstanding quantities are back in available stock. Issued quantities remain issued; this closes the request.'}</p></div>
          <div className="max-h-[40vh] overflow-auto rounded border"><Table><TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Requested</TableHead><TableHead>Reserved</TableHead><TableHead>Issued</TableHead></TableRow></TableHeader><TableBody>{custody.request.items?.map((line:any)=><TableRow key={line.id}><TableCell>{line.item?.name||line.itemId}{line.reservationLocationId&&<div className="text-xs text-muted-foreground">{storeLocations.find(l=>l.id===line.reservationLocationId)?.name||'Recorded reservation location'}</div>}</TableCell><TableCell>{line.quantityRequested} {line.item?.unitOfMeasure}</TableCell><TableCell>{line.quantityReserved}</TableCell><TableCell>{line.quantityFulfilled}</TableCell></TableRow>)}</TableBody></Table></div>
          {custody.action==='reserve'&&<div className="space-y-3">{custody.request.items.map((line:any)=><div key={line.id} className="space-y-1"><Label>{line.item?.name} — reserve {line.quantityRequested}</Label><SearchableSelect value={reservationLocations[line.id]||''} onValueChange={v=>setReservationLocations(prev=>({...prev,[line.id]:v}))} options={(inventoryItems.find(i=>i.id===line.itemId)?.stockAllocations||[]).filter((b:any)=>b.locationId&&b.availableQty>=line.quantityRequested&&storeLocations.some(l=>l.id===b.locationId&&l.isActive)).map((b:any)=>({value:b.locationId,label:(storeLocations.find(l=>l.id===b.locationId)?.name||b.locationId)+' — '+b.availableQty+' available'}))} placeholder="Select source location"/></div>)}</div>}
          {custody.action==='issue'&&<div className="space-y-2"><Label>Reserved item</Label><Select value={lineId} onValueChange={v=>{setLineId(v);setIssueQty('');}}><SelectTrigger><SelectValue placeholder="Choose item"/></SelectTrigger><SelectContent>{custody.request.items.filter((line:any)=>line.quantityReserved>0).map((line:any)=><SelectItem key={line.id} value={line.id}>{line.item?.name} — {line.quantityReserved} remaining</SelectItem>)}</SelectContent></Select><Label>Physical issue quantity</Label><Input type="number" min="0" step="any" value={issueQty} onChange={e=>setIssueQty(e.target.value)}/></div>}
          <div className="space-y-2"><Label>{custody.action==='release'?'Release reason *':'Notes'}</Label><Textarea value={custodyNote} onChange={e=>setCustodyNote(e.target.value)}/></div>
          <div className="flex justify-end gap-2"><Button variant="outline" disabled={custodyBusy} onClick={()=>setCustody(null)}>Cancel</Button><Button disabled={custodyBusy} onClick={commitCustody}>{custodyBusy?'Recording…':'Confirm '+custody.action}</Button></div>
        </div>}
      </ResponsiveDialog>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">New Inventory Request</h2><p className="text-sm text-muted-foreground">Submit a material requisition for inventory items.</p></div>
          <div className="grid gap-4 py-2">
            <div className="space-y-2"><Label>Item *</Label>
              <AsyncSearchableSelect
                value={form.item}
                onValueChange={v => setForm({ ...form, item: v })}
                fetchOptions={async () => {
                  const res = await api.get('/api/inventory?limit=999');
                  if (res.success && res.data) {
                    return (Array.isArray(res.data) ? res.data : []).filter((i: any) => i.isActive !== false).map((i: any) => ({
                      value: i.id,
                      label: `${i.name} (${i.itemCode})`,
                    }));
                  }
                  return [];
                }}
                placeholder="Select item..."
                searchPlaceholder="Search items..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Quantity *</Label><Input type="number" placeholder="10" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></div>
              <div className="space-y-2"><Label>Priority *</Label><Select value={form.priority} onValueChange={v => setForm({ ...form, priority: v })}><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger><SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem></SelectContent></Select></div>
            </div>
            <div className="space-y-2"><Label>Description</Label><Textarea placeholder="Purpose or description..." value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={2} /></div>
            <div className="space-y-2"><Label>Notes</Label><Textarea placeholder="Additional notes..." value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} /></div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating ? 'Creating...' : 'Submit Request'}</Button>
          </div>
        
      </ResponsiveDialog>
    </div>
  );
}
function InterplantTransfersPanel({items,locations}:{items:any[];locations:any[]}){
  const {hasPermission,isAdmin}=useAuthStore();
  const [rows,setRows]=useState<any[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [page,setPage]=useState(1),[total,setTotal]=useState(0),[transit,setTransit]=useState({shipments:0,bookValue:0});
  const [open,setOpen]=useState(false);
  const [valuation,setValuation]=useState<any>(null);
  const blank={sourceItemId:'',destinationItemId:'',sourceLocationId:'',destinationLocationId:'',quantity:'',equivalenceReason:''};
  const [form,setForm]=useState(blank),[equivalent,setEquivalent]=useState(false);
  const [cancel,setCancel]=useState<any>(null),[reason,setReason]=useState('');
  const [settlement,setSettlement]=useState<any>(null),[qty,setQty]=useState(''),[condition,setCondition]=useState('missing'),[confirmed,setConfirmed]=useState(false);
  const [loss,setLoss]=useState<any>(null),[financeRef,setFinanceRef]=useState('');
  const [history,setHistory]=useState<any>(null),[historyPage,setHistoryPage]=useState(1),[historyData,setHistoryData]=useState<any>(null),[historyError,setHistoryError]=useState('');
  useEffect(()=>{if(!history)return;let stopped=false;setHistoryData(null);setHistoryError('');api.get<any>('/api/inventory/interplant-transfers/'+history.id+'?page='+historyPage).then(r=>{if(stopped)return;if(r.success)setHistoryData(r.data);else setHistoryError(r.error||'Could not load custody history');}).catch(()=>{if(!stopped)setHistoryError('Could not load custody history');});return()=>{stopped=true;};},[history,historyPage]);
  const load=useCallback(async()=>{
    setLoading(true);setError('');
    try{const r=await api.get<any>('/api/inventory/interplant-transfers?page='+page);if(r.success){setRows(r.data||[]);setTotal(r.total||0);setTransit(r.inTransit||{shipments:0,bookValue:0});}else{setRows([]);setTotal(0);setError(r.error||'Could not load inter-plant transfers');}}
    catch{setRows([]);setError('Could not load inter-plant transfers');}finally{setLoading(false);}
  },[page]);
  useEffect(()=>{load();},[load]);
  const source=items.find(i=>i.id===form.sourceItemId),dest=items.find(i=>i.id===form.destinationItemId);
  useEffect(()=>{setValuation(null);},[form,equivalent]);
  const previewValuation=async()=>{
    setBusy(true);setValuation(null);
    try{const r=await api.post('/api/inventory/interplant-transfers/valuation-review',{...form,quantity:Number(form.quantity),confirmEquivalent:equivalent});if(r.success)setValuation(r.data);else toast.error(r.error||'Could not review valuation');}catch{toast.error('Could not review valuation');}finally{setBusy(false);}
  };
  const downloadFinanceEvidence=async(row:any)=>{
    setBusy(true);
    try{const r=await api.get<any>('/api/inventory/interplant-transfers/'+row.id+'/finance-evidence');if(!r.success){toast.error(r.error||'Could not export evidence');return;}const url=URL.createObjectURL(new Blob([JSON.stringify(r.data,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='inventory-finance-'+String(row.transferNumber).replace(/[^a-zA-Z0-9-]/g,'')+'.json';link.click();URL.revokeObjectURL(url);toast.success('Finance evidence exported');}catch{toast.error('Could not export finance evidence');}finally{setBusy(false);}
  };
  const submit=async()=>{
    if(!source||!dest||!form.sourceLocationId||!form.destinationLocationId||!equivalent||form.equivalenceReason.trim().length<10||!Number.isFinite(Number(form.quantity))||Number(form.quantity)<=0){toast.error('Complete all fields and confirm equivalent material');return;}
    if(source.unitCost!==dest.unitCost||source.unitCost==null){toast.error('Unequal or missing costs require approved accounting policy; review only');return;}
    setBusy(true);
    try{const r=await api.post('/api/inventory/interplant-transfers',{...form,quantity:Number(form.quantity),confirmEquivalent:true});if(r.success){toast.success('Inter-plant transfer requested');setOpen(false);setForm(blank);setEquivalent(false);await load();}else toast.error(r.error||'Could not request transfer');}catch{toast.error('Could not request transfer');}finally{setBusy(false);}
  };
  const act=async(row:any,action:'approve'|'dispatch'|'receive'|'cancel')=>{
    if(action==='approve'&&!await showConfirm({title:'Approve inter-plant transfer',description:'Confirm both item records represent the same physical material at the same unit cost. Both items are held against competing stock changes until receipt or cancellation.',confirmLabel:'Approve transfer'}))return;
    if(action==='dispatch'&&!await showConfirm({title:'Confirm physical dispatch',description:'Confirm the full quantity has left the source warehouse. Source available stock is debited immediately; the transfer retains its recorded book value in transit until receipt or confirmed physical return.',confirmLabel:'Confirm dispatch'}))return;
    if(action==='receive'&&!await showConfirm({title:'Confirm full physical receipt',description:'Confirm the entire requested quantity arrived at the destination warehouse. The source was debited at dispatch. This posts the destination receipt and clears in-transit custody.',confirmLabel:'Confirm receipt'}))return;
    if(action==='cancel'&&reason.trim().length<5){toast.error('Enter cancellation reason');return;}
    if(action==='cancel'&&['approved','in_transit'].includes(row.status)&&!await showConfirm({title:'Confirm source custody',description:'Confirm the full quantity physically remains at or has returned to the source warehouse. A dispatched shipment is credited back to source only on confirmation.',confirmLabel:'Confirm cancellation'}))return;
    setBusy(true);
    try{const r=await api.put('/api/inventory/interplant-transfers/'+row.id,{action,...(action==='approve'?{confirmEquivalent:true}:action==='dispatch'?{confirmDispatched:true}:action==='receive'?{confirmReceived:true}:{reason,confirmReturned:true})});if(r.success){toast.success('Transfer updated');setCancel(null);await load();}else toast.error(r.error||'Could not update transfer');}catch{toast.error('Could not update transfer');}finally{setBusy(false);}
  };
  const openSettlement=(row:any,action:string)=>{
    const remaining=row.quantity-row.receivedQuantity-row.returnedQuantity-(row.writtenOffQuantity||0);
    setSettlement({row,action,operationId:crypto.randomUUID()});setQty(String(action==='recover'?row.exceptionQuantity:remaining-row.exceptionQuantity));setCondition(row.exceptionType||'missing');setReason('');setConfirmed(false);
  };
  const saveSettlement=async()=>{
    if(!settlement||!confirmed||!Number.isFinite(Number(qty))||Number(qty)<=0||reason.trim().length<10)return;
    setBusy(true);
    try{const {row,action,operationId}=settlement;const r=await api.put('/api/inventory/interplant-transfers/'+row.id,{action,operationId,expectedRevision:row.custodyRevision,quantity:Number(qty),reason,condition,confirmReceived:true,confirmReturned:true,confirmRecovered:true});if(r.success){toast.success('Shipment custody updated');setSettlement(null);await load();}else toast.error(r.error||'Could not save custody event');}catch{toast.error('Could not save custody event');}finally{setBusy(false);}
  };
  const startLoss=(row:any,action:string,request?:any)=>{setLoss({row,action,request});setQty(String(row.exceptionQuantity||0));setReason('');setFinanceRef('');setConfirmed(false);};
  const saveLoss=async()=>{
    if(!loss||!confirmed||reason.trim().length<10)return;
    const {row,action,request}=loss;
    setBusy(true);
    try{const r=await api.post('/api/inventory/interplant-transfers/'+row.id+'/loss-disposition',action==='request'?{action,quantity:Number(qty),expectedRevision:row.custodyRevision,evidence:reason}:{action,requestId:request.id,decisionNotes:reason,financeReference:financeRef,confirmFinanceApproval:confirmed});if(r.success){toast.success('Loss disposition recorded');setLoss(null);setHistory(null);await load();}else toast.error(r.error||'Could not record loss disposition');}catch{toast.error('Could not record loss disposition');}finally{setBusy(false);}
  };
  const option=(i:any)=>({value:i.id,label:(i.plant?.name||i.plantId)+' — '+i.itemCode+' · '+i.name});
  return <Card className="border-border shadow-sm"><CardContent className="space-y-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold">Inter-plant transfers</h2><p className="text-sm text-muted-foreground">Move equivalent stock between separate plant-owned records. Select All Plants; write authority at both plants is required.</p></div>{!error&&(hasPermission('inventory_transfers.create')||isAdmin())&&<Button onClick={()=>{setForm(blank);setEquivalent(false);setOpen(true);}}>New inter-plant transfer</Button>}</div>
    {!error&&<div className="grid grid-cols-2 gap-3"><div className="rounded border p-3"><div className="text-xs text-muted-foreground">Dispatched shipments in transit</div><div className="text-xl font-semibold">{transit.shipments}</div></div><div className="rounded border p-3"><div className="text-xs text-muted-foreground">In-transit book value (not available stock)</div><div className="text-xl font-semibold">{formatCurrency(transit.bookValue)}</div></div></div>}
    {error?<p role="alert" className="text-sm text-destructive">{error} <Button variant="link" onClick={load}>Retry</Button></p>:loading?<p className="text-sm text-muted-foreground">Loading transfers…</p>:<><div className="overflow-auto"><Table><TableHeader><TableRow><TableHead>Transfer</TableHead><TableHead>Source</TableHead><TableHead>Destination</TableHead><TableHead>Quantity</TableHead><TableHead>Book value</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader><TableBody>{rows.length===0?<TableRow><TableCell colSpan={7}>No inter-plant transfers.</TableCell></TableRow>:rows.map(r=><TableRow key={r.id}><TableCell className="font-mono text-xs">{r.transferNumber}<div><Button variant="link" size="sm" onClick={()=>{setHistoryPage(1);setHistory(r);}}>Custody history</Button></div></TableCell><TableCell>{r.sourcePlantName}<div className="text-xs text-muted-foreground">{r.sourceItemCode} · {r.sourceLocationName}</div></TableCell><TableCell>{r.destinationPlantName}<div className="text-xs text-muted-foreground">{r.destinationItemCode} · {r.destinationLocationName}</div></TableCell><TableCell>{r.quantity} {r.unit}{r.settlementVersion===1&&r.dispatchedAt&&<div className="text-xs text-muted-foreground">Received {r.receivedQuantity} · Returned {r.returnedQuantity}{r.writtenOffQuantity>0&&<> · Written off {r.writtenOffQuantity}</>}<br/>Outstanding {r.quantity-r.receivedQuantity-r.returnedQuantity-(r.writtenOffQuantity||0)}{r.exceptionQuantity>0&&<span className="text-amber-600"> · {r.exceptionQuantity} {r.exceptionType}</span>}</div>}</TableCell><TableCell>{formatCurrency(r.transferValue)}{r.status==='in_transit'&&<div className="text-xs text-muted-foreground">Transit: {formatCurrency(r.remainingValue)}</div>}</TableCell><TableCell><Badge variant="outline">{r.status.replaceAll('_',' ')}</Badge>{r.dispatchedAt&&<div className="text-xs text-muted-foreground">Dispatched {formatDate(r.dispatchedAt)}</div>}</TableCell><TableCell className="whitespace-nowrap">{r.status==='pending'&&(hasPermission('inventory_transfers.approve')||isAdmin())&&<Button disabled={busy} size="sm" variant="outline" onClick={()=>act(r,'approve')}>Approve</Button>}{r.status==='approved'&&(hasPermission('inventory_transfers.update')||isAdmin())&&<Button disabled={busy} size="sm" variant="outline" onClick={()=>act(r,'dispatch')}>Confirm dispatch</Button>}{r.status==='in_transit'&&(hasPermission('inventory_transfers.update')||isAdmin())&&<Button disabled={busy} size="sm" variant="outline" onClick={()=>openSettlement(r,'receive')}>Record receipt</Button>}{['pending','approved'].includes(r.status)&&(hasPermission('inventory_transfers.update')||isAdmin())&&<Button disabled={busy} variant="ghost" size="sm" onClick={()=>{setReason('');setCancel(r);}}>Cancel</Button>}{r.status==='in_transit'&&<div className="flex flex-wrap gap-1 mt-1">{(hasPermission('inventory_transfers.update')||isAdmin())&&<><Button size="sm" variant="outline" disabled={busy} onClick={()=>openSettlement(r,'cancel')}>Record return</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>openSettlement(r,'report')}>Report discrepancy</Button></>}{r.exceptionQuantity>0&&(hasPermission('inventory_transfers.approve')||isAdmin())&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>openSettlement(r,'recover')}>Confirm recovery</Button>}{r.exceptionQuantity>0&&(hasPermission('inventory_transfers.update')||isAdmin())&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>startLoss(r,'request')}>Request loss disposition</Button>}</div>}</TableCell></TableRow>)}</TableBody></Table></div><div className="flex items-center justify-end gap-2"><Button variant="outline" size="sm" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-sm">{page} / {Math.max(1,Math.ceil(total/25))}</span><Button variant="outline" size="sm" disabled={page*25>=total} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>}
    <ResponsiveDialog open={open} onOpenChange={setOpen}><div className="space-y-3"><h2 className="text-lg font-semibold">Request inter-plant transfer</h2><p className="text-sm text-muted-foreground">Choose matching physical items. Unequal recorded unit costs can be reviewed for finance, but cannot be posted without an approved accounting policy.</p>
      <Label>Source item</Label><SearchableSelect value={form.sourceItemId} onValueChange={v=>setForm({...blank,sourceItemId:v})} options={items.filter(i=>i.isActive!==false&&i.locationId&&i.currentStock>0).map(option)} placeholder="Select source item"/>
      <Label>Source warehouse</Label><SearchableSelect value={form.sourceLocationId} onValueChange={v=>setForm(p=>({...p,sourceLocationId:v}))} options={(source?.stockAllocations||[]).filter((b:any)=>b.locationId&&b.availableQty>0&&locations.some(l=>l.id===b.locationId&&l.isActive)).map((b:any)=>({value:b.locationId,label:(locations.find(l=>l.id===b.locationId)?.name||b.locationId)+' — '+b.availableQty+' available'}))} placeholder="Select source warehouse"/>
      <Label>Destination item</Label><SearchableSelect value={form.destinationItemId} onValueChange={v=>setForm(p=>({...p,destinationItemId:v,destinationLocationId:''}))} options={items.filter(i=>source&&i.plantId!==source.plantId&&i.isActive!==false&&i.locationId&&i.unitOfMeasure===source.unitOfMeasure&&i.category===source.category&&i.unitCost!=null).map(option)} placeholder="Select equivalent destination item"/>
      <Label>Destination warehouse</Label><SearchableSelect value={form.destinationLocationId} onValueChange={v=>setForm(p=>({...p,destinationLocationId:v}))} options={locations.filter(l=>dest&&l.plantId===dest.plantId&&l.isActive).map(l=>({value:l.id,label:l.name}))} placeholder="Select destination warehouse"/>
      <Label>Transfer quantity</Label><Input type="number" min="0" step="any" value={form.quantity} onChange={e=>setForm(p=>({...p,quantity:e.target.value}))}/>
      <Label>Evidence of physical item equivalence</Label><Textarea value={form.equivalenceReason} onChange={e=>setForm(p=>({...p,equivalenceReason:e.target.value}))} placeholder="Manufacturer part number, specification, engineer verification…"/>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={equivalent} onChange={e=>setEquivalent(e.target.checked)}/> I confirm the item records represent equivalent physical stock.</label>
      {valuation&&<div className="rounded border p-3 space-y-2 text-sm"><h3 className="font-medium">Recorded cost comparison — not a posting</h3><div>Source unit cost: {valuation.sourceUnitCost} · Destination unit cost: {valuation.destinationUnitCost}</div><div>Source book amount: {valuation.sourceValue} · At destination existing cost: {valuation.destinationAtExistingCost}</div><div>Difference: {valuation.variance}</div><p className="text-xs text-muted-foreground">{valuation.notice}</p></div>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={()=>setOpen(false)}>Cancel</Button><Button variant="outline" disabled={busy||!equivalent||!source||!dest} onClick={previewValuation}>Review cost difference</Button><Button disabled={busy||!source||!dest||source.unitCost==null||source.unitCost!==dest.unitCost} onClick={submit}>Submit request</Button></div>
    </div></ResponsiveDialog>
    <ResponsiveDialog open={!!cancel} onOpenChange={v=>{if(!v)setCancel(null);}}><div className="space-y-3"><h2 className="text-lg font-semibold">Cancel transfer</h2><Label>Reason</Label><Textarea value={reason} onChange={e=>setReason(e.target.value)}/><Button disabled={busy||reason.trim().length<5} onClick={()=>cancel&&act(cancel,'cancel')}>Confirm cancellation</Button></div></ResponsiveDialog>
    <ResponsiveDialog open={!!settlement} onOpenChange={v=>{if(!v&&!busy)setSettlement(null);}}>
      {settlement&&<div className="space-y-3"><h2 className="text-lg font-semibold">{{receive:'Record serviceable receipt',cancel:'Record physical return',report:'Report shipment discrepancy',recover:'Verify physical recovery'}[settlement.action as 'receive'|'cancel'|'report'|'recover']}</h2><p className="text-sm text-muted-foreground">Outstanding: {settlement.row.quantity-settlement.row.receivedQuantity-settlement.row.returnedQuantity-(settlement.row.writtenOffQuantity||0)} {settlement.row.unit}. Reported exception: {settlement.row.exceptionQuantity}. Missing or damaged stock stays outside available stock; recovery only clears the exception, not the transit balance.</p><Label>Quantity *</Label><Input type="number" min="0" step="any" value={qty} onChange={e=>setQty(e.target.value)}/>{settlement.action==='report'&&<><Label>Condition</Label><Select value={condition} onValueChange={setCondition}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="missing">Missing / short shipment</SelectItem><SelectItem value="damaged">Damaged / unserviceable</SelectItem></SelectContent></Select></>}<Label>Evidence / notes *</Label><Textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Reference delivery note, inspection, recovery evidence…"/><label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm the recorded quantity and physical evidence.</label><div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={()=>setSettlement(null)}>Close</Button><Button disabled={busy||!confirmed||reason.trim().length<10||!(Number(qty)>0)} onClick={saveSettlement}>Save custody event</Button></div></div>}
    </ResponsiveDialog>
    <ResponsiveDialog open={!!history} onOpenChange={v=>{if(!v)setHistory(null);}}><div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Shipment custody history</h2>{historyData?.transfer.settlementVersion===1&&(hasPermission('inventory_transfers.view')||hasPermission('inventory_transfers.approve')||hasPermission('inventory_transfers.update')||isAdmin())&&<Button variant="outline" size="sm" disabled={busy} onClick={()=>downloadFinanceEvidence(historyData.transfer)}>Export finance evidence</Button>}</div>{historyError?<p role="alert" className="text-destructive text-sm">{historyError}</p>:!historyData?<p>Loading history…</p>:<><p className="text-sm text-muted-foreground">Dispatch evidence is held on the shipment header. Earlier legacy receipts are not reconstructed.</p>{(historyData.lossRequests||[]).map((l:any)=><div key={l.id} className="rounded border p-3"><div className="font-medium">Loss disposition — {l.status}</div><p className="text-sm">{l.quantity} {historyData.transfer.unit} · {formatCurrency(l.bookValue)} · {l.condition}</p><p className="text-xs break-words">{l.evidence}</p>{l.financeReference&&<p className="text-xs">External finance reference: {l.financeReference}</p>}{l.status==='pending'&&isAdmin()&&<div className="flex gap-2 mt-2"><Button size="sm" onClick={()=>{setHistory(null);startLoss(historyData.transfer,'approve',l);}}>Review approval</Button><Button size="sm" variant="outline" onClick={()=>{setHistory(null);startLoss(historyData.transfer,'reject',l);}}>Reject request</Button></div>}</div>)}{historyData.events.length===0?<p className="text-sm">No settlement events recorded.</p>:historyData.events.map((e:any)=><div key={e.id} className="rounded border p-3"><div className="flex justify-between gap-2"><span className="font-medium capitalize">{e.action} {e.condition||''}</span><span>{e.quantity} {historyData.transfer.unit}</span></div><p className="text-xs text-muted-foreground">{formatDate(e.createdAt)} · Revision {e.sequence}</p><p className="text-sm break-words">{e.reason}</p></div>)}<div className="flex justify-end gap-2"><Button size="sm" variant="outline" disabled={historyPage<=1} onClick={()=>setHistoryPage(n=>n-1)}>Previous</Button><Button size="sm" variant="outline" disabled={historyPage*25>=historyData.total} onClick={()=>setHistoryPage(n=>n+1)}>Next</Button></div></>}</div></ResponsiveDialog>
    <ResponsiveDialog open={!!loss} onOpenChange={v=>{if(!v&&!busy)setLoss(null);}}>{loss&&<div className="space-y-3"><h2 className="text-lg font-semibold">{loss.action==='request'?'Request permanent loss disposition':loss.action==='approve'?'Approve documented inventory loss':'Reject loss request'}</h2><p className="text-sm text-muted-foreground">This is a stock subledger disposition, not a general ledger posting. No usable stock is credited. Approval requires a different administrator and a genuine external finance authorization reference.</p>{loss.action==='request'?<><Label>Unrecoverable quantity</Label><Input type="number" min="0" step="any" value={qty} onChange={e=>setQty(e.target.value)}/></>:<p className="text-sm">{loss.request.quantity} {loss.row.unit} — {formatCurrency(loss.request.bookValue)}</p>}<Label>{loss.action==='request'?'Physical investigation evidence':'Decision notes'}</Label><Textarea value={reason} onChange={e=>setReason(e.target.value)}/>{loss.action==='approve'&&<><Label>External finance authorization reference *</Label><Input value={financeRef} onChange={e=>setFinanceRef(e.target.value)}/></>}<label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{loss.action==='approve'?'I confirm the documented external finance approval and physical investigation.':'I confirm this documented evidence and decision.'}</label><div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={()=>setLoss(null)}>Close</Button><Button disabled={busy||!confirmed||reason.trim().length<10||(loss.action==='approve'&&financeRef.trim().length<5)||(loss.action==='request'&&!(Number(qty)>0))} onClick={saveLoss}>Submit {loss.action}</Button></div></div>}</ResponsiveDialog>
  </CardContent></Card>;
}

export function InventoryTransfersPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState({ item: '', quantity: '', fromLocation: '', toLocation: '', notes: '' });

  const transferStatusColors: Record<string, string> = { pending: 'bg-amber-50 text-amber-700 border-amber-200', in_transit: 'bg-sky-50 text-sky-700 border-sky-200', completed: 'bg-emerald-50 text-emerald-700 border-emerald-200', cancelled: 'bg-slate-100 text-slate-600 border-slate-200' };

  const fetchTransfers = useCallback(async () => {
    try {
      const [txRes, itemRes, locRes] = await Promise.all([
        api.get<any>('/api/inventory/transfers'),
        api.get<any>('/api/inventory'),
        api.get<any>('/api/inventory/locations'),
      ]);
      if (txRes.success) { setTransfers(txRes.data || []); setKpis(txRes.kpis || {}); setLoadError(null); }
      else { setTransfers([]); setKpis({}); setLoadError(txRes.error || 'Could not load transfers'); }
      if (itemRes.success) setInventoryItems(itemRes.data || []);
      if (locRes.success) setLocations(locRes.data || []);
    } catch { setTransfers([]); setKpis({}); setLoadError('Could not load transfers'); } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchTransfers(); }, [fetchTransfers]);

  const filtered = transfers.filter((t: any) => {
    const matchSearch = t.transferNumber?.toLowerCase().includes(search.toLowerCase()) || t.item?.name?.toLowerCase().includes(search.toLowerCase()) || t.fromLocation?.name?.toLowerCase().includes(search.toLowerCase()) || t.toLocation?.name?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || t.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const kpiCards = [
    { label: 'Total Transfers', value: kpis.total || 0, icon: Truck, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Pending', value: (kpis.pending || 0) + (kpis.inTransit || 0), icon: ArrowRightLeft, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Completed', value: kpis.completed || 0, icon: CheckCircle2, color: 'text-teal-600 bg-teal-50 dark:bg-teal-900/30 dark:text-teal-400' },
    { label: 'Cancelled', value: kpis.cancelled || 0, icon: XCircle, color: 'text-slate-600 bg-slate-100 dark:bg-slate-900/30 dark:text-slate-400' },
  ];

  const handleCreate = async () => {
    if (!form.item || !form.quantity || !form.fromLocation || !form.toLocation) { toast.error('Please fill in all required fields'); return; }
    if (form.fromLocation === form.toLocation) { toast.error('From and To locations cannot be the same'); return; }
    const source=inventoryItems.find(i=>i.id===form.item)?.stockAllocations?.find((b:any)=>b.locationId===form.fromLocation);
    if(!source||!Number.isFinite(Number(form.quantity))||Number(form.quantity)<=0||Number(form.quantity)>source.availableQty){toast.error('Enter a positive quantity within the source balance');return;}
    setCreating(true);
    try {
      const res = await api.post('/api/inventory/transfers', {
        itemId: form.item,
        allocationMode:'allocated',
        quantity: Number(form.quantity),
        fromLocationId: form.fromLocation,
        toLocationId: form.toLocation,
        notes: form.notes || null,
      });
      if (res.success) { toast.success('Transfer created successfully'); setCreateOpen(false); setForm({ item: '', quantity: '', fromLocation: '', toLocation: '', notes: '' }); fetchTransfers(); }
      else toast.error(res.error || 'Failed to create transfer');
    } catch { toast.error('Failed to create transfer'); } finally { setCreating(false); }
  };

  const handleAction = async (id: string, action: 'approve' | 'complete' | 'cancel') => {
    try {
      if (action === 'complete' && !await showConfirm({title:'Confirm physical relocation',description:'Confirm the requested quantity has physically arrived at the destination. Total item stock stays unchanged.',confirmLabel:'Confirm receipt'})) return;
      if(action==='cancel'&&transfers.find(t=>t.id===id)?.status==='in_transit'&&!await showConfirm({title:'Confirm stock at source',description:'Confirm the full transfer quantity remains at or has returned to its source location.',confirmLabel:'Confirm cancellation'}))return;
      const res = await api.put(`/api/inventory/transfers/${id}`, { action, ...(action === 'complete' ? { confirmReceived: true } : {}),...(action==='cancel'?{confirmReturned:true}:{}) });
      if (res.success) { toast.success(`Transfer ${action}d`); fetchTransfers(); }
      else toast.error(res.error || `Failed to ${action}`);
    } catch { toast.error(`Failed to ${action}`); }
  };

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Inventory Transfers</h1><p className="text-muted-foreground mt-1">Transfer part or all of available stock between verified same-plant locations</p></div>
        {(hasPermission('inventory_transfers.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />New Transfer</Button>}
      </div>
      <div className="rounded-lg border bg-muted/30 p-3 text-sm">Choose the actual source and quantity. Approval holds stock changes for this item until confirmed receipt or cancellation. Use the inter-plant panel below for transfers between separate plant-owned records.</div>
      {loadError && <div role="alert" className="text-sm text-destructive">{loadError} <Button variant="link" onClick={fetchTransfers}>Retry</Button></div>}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search transfers..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-40"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="pending">Pending</SelectItem><SelectItem value="in_transit">In Transit</SelectItem><SelectItem value="completed">Completed</SelectItem><SelectItem value="cancelled">Cancelled</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>Transfer #</TableHead><TableHead>Item</TableHead><TableHead>Qty</TableHead><TableHead className="hidden sm:table-cell">From</TableHead><TableHead className="hidden sm:table-cell">To</TableHead><TableHead>Status</TableHead><TableHead className="hidden md:table-cell">Date</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={8} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="h-48"><EmptyState icon={Truck} title="No transfers found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map((t: any) => (
              <TableRow key={t.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-sm font-medium">{t.transferNumber}</TableCell>
                <TableCell className="font-medium">{t.item?.name || '-'}</TableCell>
                <TableCell className="font-medium">{t.quantity}</TableCell>
                <TableCell className="hidden sm:table-cell"><Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">{t.fromLocation?.code || '-'}</Badge></TableCell>
                <TableCell className="hidden sm:table-cell"><Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200">{t.toLocation?.code || '-'}</Badge></TableCell>
                <TableCell><Badge variant="outline" className={transferStatusColors[t.status]}>{t.status?.replace('_', ' ').toUpperCase()}</Badge></TableCell>
                <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{formatDate(t.createdAt)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {(hasPermission('inventory_transfers.approve') || isAdmin()) && t.status === 'pending' && <Button size="sm" variant="outline" className="h-7 text-xs mr-1" onClick={() => handleAction(t.id, 'approve')}>Approve</Button>}
                  {(hasPermission('inventory_transfers.update') || isAdmin()) && t.status === 'in_transit' && <Button size="sm" variant="outline" className="h-7 text-xs mr-1" onClick={() => handleAction(t.id, 'complete')}>Complete</Button>}
                  {(hasPermission('inventory_transfers.update') || isAdmin()) && (t.status === 'pending' || t.status === 'in_transit') && <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600" onClick={() => handleAction(t.id, 'cancel')}>Cancel</Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">New Inventory Transfer</h2><p className="text-sm text-muted-foreground">Choose an allocated source and destination. Total item stock does not change.</p></div>
          <div className="grid gap-4 py-2">
            <div className="space-y-2"><Label>Item *</Label>
              <SearchableSelect
                value={form.item}
                onValueChange={v=>{const item=inventoryItems.find(i=>i.id===v);const bucket=item?.stockAllocations?.find((b:any)=>b.availableQty>0&&locations.some(l=>l.id===b.locationId&&l.isActive&&l.plantId===item.plantId));setForm(prev=>({...prev,item:v,quantity:'',fromLocation:bucket?.locationId||'',toLocation:''}));}}
                options={inventoryItems.filter(i=>i.isActive!==false&&i.locationId&&i.stockAllocations?.some((b:any)=>b.availableQty>0&&locations.some(l=>l.id===b.locationId&&l.isActive&&l.plantId===i.plantId))).map(i=>({value:i.id,label:`${i.name} (${i.itemCode})`}))}
                placeholder="Select item with registered location..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Source location *</Label><SearchableSelect value={form.fromLocation} onValueChange={v=>setForm(prev=>({...prev,fromLocation:v,toLocation:'',quantity:''}))} options={(inventoryItems.find(i=>i.id===form.item)?.stockAllocations||[]).filter((b:any)=>b.availableQty>0&&locations.some(l=>l.id===b.locationId&&l.isActive)).map((b:any)=>({value:b.locationId,label:(locations.find(l=>l.id===b.locationId)?.name||b.locationId)+' — '+b.availableQty+' available'}))} placeholder="Select source"/></div>
              <div className="space-y-2"><Label>Transfer quantity *</Label><Input type="number" min="0" step="any" value={form.quantity} onChange={e=>setForm(prev=>({...prev,quantity:e.target.value}))} placeholder="Enter quantity"/></div>
            </div>
            <div className="space-y-2"><Label>To Location *</Label>
              <AsyncSearchableSelect
                value={form.toLocation}
                onValueChange={v => setForm({ ...form, toLocation: v })}
                fetchOptions={async () => {
                  const res = await api.get('/api/inventory/locations?limit=999');
                  if (res.success && res.data) {
                    return (Array.isArray(res.data) ? res.data : []).filter((l: any) => l.isActive !== false && l.id !== form.fromLocation && l.plantId === inventoryItems.find(i=>i.id===form.item)?.plantId).map((l: any) => ({
                      value: l.id,
                      label: `${l.name} (${l.code})`,
                    }));
                  }
                  return [];
                }}
                deps={[form.fromLocation,form.item]}
                placeholder="Select location..."
                searchPlaceholder="Search locations..."
              />
            </div>
            <div className="space-y-2"><Label>Notes</Label><Textarea placeholder="Additional notes..." value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={3} /></div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating ? 'Creating...' : 'Create Transfer'}</Button>
          </div>
        
      </ResponsiveDialog>
      <InterplantTransfersPanel items={inventoryItems} locations={locations}/>
    </div>
  );
}
export function InventorySuppliersPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [form, setForm] = useState({ name: '', code: '', contactPerson: '', email: '', phone: '', address: '', city: '', country: '', website: '', rating: '' });

  const fetchSuppliers = useCallback(async () => {
    try {
      const res = await api.get<any>('/api/suppliers');
      if (res.success) { setSuppliers(res.data || []); setKpis(res.kpis || {}); }
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchSuppliers(); }, [fetchSuppliers]);

  const supplierStatusColors: Record<string, string> = { active: 'bg-emerald-50 text-emerald-700 border-emerald-200', on_hold: 'bg-amber-50 text-amber-700 border-amber-200', inactive: 'bg-slate-100 text-slate-600 border-slate-200' };

  const filtered = suppliers.filter((s: any) => {
    const matchSearch = s.code?.toLowerCase().includes(search.toLowerCase()) || s.name?.toLowerCase().includes(search.toLowerCase()) || s.contactPerson?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || (filterStatus === 'active' ? s.isActive : !s.isActive);
    return matchSearch && matchStatus;
  });

  const kpiCards = [
    { label: 'Total Suppliers', value: kpis.total || 0, icon: Building, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Active', value: kpis.active || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Inactive', value: kpis.inactive || 0, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Top Rated', value: suppliers.filter((s: any) => s.rating >= 4).length, icon: Star, color: 'text-violet-600 bg-violet-50 dark:bg-violet-900/30 dark:text-violet-400' },
  ];

  const handleCreate = async () => {
    if (!form.name || !form.code) { toast.error('Name and code are required'); return; }
    setCreating(true);
    try {
      const res = await api.post('/api/suppliers', {
        name: form.name,
        code: form.code,
        contactPerson: form.contactPerson || null,
        email: form.email || null,
        phone: form.phone || null,
        address: form.address || null,
        city: form.city || null,
        country: form.country || null,
        website: form.website || null,
        rating: form.rating ? parseInt(form.rating) : null,
      });
      if (res.success) { toast.success(`Supplier ${form.name} added successfully`); setCreateOpen(false); setForm({ name: '', code: '', contactPerson: '', email: '', phone: '', address: '', city: '', country: '', website: '', rating: '' }); fetchSuppliers(); }
      else toast.error(res.error || 'Failed to add supplier');
    } catch { toast.error('Failed to add supplier'); } finally { setCreating(false); }
  };

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Suppliers</h1><p className="text-muted-foreground mt-1">Manage supplier information, contacts, and performance metrics</p></div>
        {(hasPermission('inventory.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />Add Supplier</Button>}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search suppliers..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-36"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Company</TableHead><TableHead className="hidden sm:table-cell">Contact</TableHead><TableHead className="hidden md:table-cell">Email</TableHead><TableHead className="hidden lg:table-cell">Rating</TableHead><TableHead>Status</TableHead><TableHead className="hidden xl:table-cell text-right">Items</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={8} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="h-48"><EmptyState icon={Building} title="No suppliers found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map((s: any) => (
              <TableRow key={s.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-sm font-medium">{s.code}</TableCell>
                <TableCell className="font-medium">{s.name}</TableCell>
                <TableCell className="hidden sm:table-cell text-muted-foreground">{s.contactPerson || '-'}</TableCell>
                <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{s.email || '-'}</TableCell>
                <TableCell className="hidden lg:table-cell"><span className="text-amber-500">{'★'.repeat(s.rating || 0)}</span><span className="text-muted/30">{'★'.repeat(5 - (s.rating || 0))}</span></TableCell>
                <TableCell><Badge variant="outline" className={s.isActive ? supplierStatusColors.active : supplierStatusColors.inactive}>{s.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge></TableCell>
                <TableCell className="hidden xl:table-cell text-right font-medium">{s._count?.items || 0}</TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">Add New Supplier</h2><p className="text-sm text-muted-foreground">Register a new supplier in the system.</p></div>
          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Company Name *</Label><Input placeholder="SKF Industries" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-2"><Label>Code *</Label><Input placeholder="SUP-0001" value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Contact Person</Label><Input placeholder="John Smith" value={form.contactPerson} onChange={e => setForm({ ...form, contactPerson: e.target.value })} /></div>
              <div className="space-y-2"><Label>Email</Label><Input type="email" placeholder="john@company.com" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Phone</Label><Input placeholder="+1-555-0100" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="space-y-2"><Label>Rating (1-5)</Label><Input type="number" min="1" max="5" placeholder="4" value={form.rating} onChange={e => setForm({ ...form, rating: e.target.value })} /></div>
            </div>
            <div className="space-y-2"><Label>Address</Label><Input placeholder="Full address..." value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>City</Label><Input placeholder="City" value={form.city} onChange={e => setForm({ ...form, city: e.target.value })} /></div>
              <div className="space-y-2"><Label>Country</Label><Input placeholder="Country" value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} /></div>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating ? 'Adding...' : 'Add Supplier'}</Button>
          </div>
        
      </ResponsiveDialog>
    </div>
  );
}
export function InventoryPurchaseOrdersPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [form, setForm] = useState({ supplier: '', priority: '', expectedDate: '', notes: '' });
  const [lineItems, setLineItems] = useState<{ itemId: string; quantity: string; unitCost: string; description: string }[]>([]);

  const addLineItem = () => setLineItems(current => [...current, { itemId: '', quantity: '1', unitCost: '0', description: '' }]);
  const removeLineItem = (idx: number) => setLineItems(current => current.filter((_, i) => i !== idx));
  const updateLineItem = (idx: number, field: string, value: string) => {
    setLineItems(current => current.map((lineItem, i) =>
      i === idx ? { ...lineItem, [field]: value } : lineItem
    ));
  };

  const inventoryItemOptions = useMemo(() =>
    inventoryItems.map((it: any) => ({
      value: it.id,
      label: `${it.name} (${it.itemCode}) - ${formatCurrency(it.unitCost || 0)}/unit`,
    })),
    [inventoryItems]
  );

  const lineItemTotal = useMemo(() =>
    lineItems.reduce((sum, li) => sum + (parseFloat(li.quantity) || 0) * (parseFloat(li.unitCost) || 0), 0),
    [lineItems]
  );

  const [expandedPo, setExpandedPo] = useState<string | null>(null);

  const fetchOrders = useCallback(async () => {
    try {
      const [poRes, supRes, itemRes] = await Promise.all([
        api.get<any>('/api/purchase-orders'),
        api.get<any>('/api/suppliers'),
        api.get<any>('/api/inventory'),
      ]);
      if (poRes.success) { setOrders(poRes.data || []); setKpis(poRes.kpis || {}); }
      if (supRes.success) setSuppliers(supRes.data || []);
      if (itemRes.success) setInventoryItems(itemRes.data || []);
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  const poStatusColors: Record<string, string> = { draft: 'bg-slate-100 text-slate-600 border-slate-200', pending: 'bg-amber-50 text-amber-700 border-amber-200', approved: 'bg-emerald-50 text-emerald-700 border-emerald-200', partially_received: 'bg-sky-50 text-sky-700 border-sky-200', received: 'bg-teal-50 text-teal-700 border-teal-200', cancelled: 'bg-red-50 text-red-600 border-red-200' };

  const filtered = orders.filter((po: any) => {
    const matchSearch = po.poNumber?.toLowerCase().includes(search.toLowerCase()) || po.supplier?.name?.toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === 'all' || po.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const kpiCards = [
    { label: 'Total POs', value: kpis.total || 0, icon: ShoppingCart, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Pending', value: kpis.pending || 0, icon: Clock, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'Approved', value: kpis.approved || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Received', value: kpis.received || 0, icon: Check, color: 'text-teal-600 bg-teal-50 dark:bg-teal-900/30 dark:text-teal-400' },
  ];

  const handleCreate = async () => {
    if (!form.supplier || !form.priority) { toast.error('Supplier and priority are required'); return; }
    if (lineItems.length === 0) { toast.error('At least one line item is required'); return; }
    const validItems = lineItems.filter(li => li.itemId && li.quantity);
    if (validItems.length === 0) { toast.error('Please select an item and quantity for at least one line item'); return; }
    setCreating(true);
    try {
      const items = validItems.map(li => ({
        itemId: li.itemId,
        quantity: parseFloat(li.quantity) || 0,
        unitCost: parseFloat(li.unitCost) || 0,
        description: li.description || undefined,
      }));
      const res = await api.post('/api/purchase-orders', {
        supplierId: form.supplier,
        priority: form.priority,
        expectedDelivery: form.expectedDate || null,
        notes: form.notes || null,
        items,
      });
      if (res.success) { toast.success('Purchase order created successfully'); setCreateOpen(false); setForm({ supplier: '', priority: '', expectedDate: '', notes: '' }); setLineItems([]); fetchOrders(); }
      else toast.error(res.error || 'Failed to create PO');
    } catch { toast.error('Failed to create PO'); } finally { setCreating(false); }
  };

  const handleDialogClose = (open: boolean) => {
    setCreateOpen(open);
    if (!open) { setLineItems([]); }
  };

  const handleAction = async (id: string, action: 'approve') => {
    try {
      const res = await api.post(`/api/purchase-orders/${id}/${action}`, {});
      if (res.success) { toast.success(`PO ${action}d`); fetchOrders(); }
      else toast.error(res.error || `Failed to ${action}`);
    } catch { toast.error(`Failed to ${action}`); }
  };

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Purchase Orders</h1><p className="text-muted-foreground mt-1">Create and manage purchase orders for inventory replenishment</p></div>
        {(hasPermission('inventory.create') || isAdmin()) && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />New PO</Button>}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search purchase orders..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterStatus} onValueChange={setFilterStatus}><SelectTrigger className="w-48"><SelectValue placeholder="Status" /></SelectTrigger><SelectContent><SelectItem value="all">All Status</SelectItem><SelectItem value="draft">Draft</SelectItem><SelectItem value="approved">Approved</SelectItem><SelectItem value="partially_received">Partial</SelectItem><SelectItem value="received">Received</SelectItem><SelectItem value="cancelled">Cancelled</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>PO #</TableHead><TableHead>Supplier</TableHead><TableHead className="hidden sm:table-cell">Items</TableHead><TableHead className="hidden sm:table-cell">Amount</TableHead><TableHead className="hidden md:table-cell">Priority</TableHead><TableHead>Status</TableHead><TableHead className="hidden lg:table-cell">Date</TableHead><TableHead className="hidden lg:table-cell">Actions</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={8} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="h-48"><EmptyState icon={ShoppingCart} title="No purchase orders found" description="Try adjusting your search or filters." /></TableCell></TableRow>
            ) : filtered.map((po: any) => (
              <React.Fragment key={po.id}>
                <TableRow className="hover:bg-muted/30 cursor-pointer" onClick={() => setExpandedPo(expandedPo === po.id ? null : po.id)}>
                  <TableCell className="font-mono text-sm font-medium"><div className="flex items-center gap-1.5"><ChevronRight className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${expandedPo === po.id ? 'rotate-90' : ''}`} />{po.poNumber}</div></TableCell>
                  <TableCell className="font-medium">{po.supplier?.name || '-'}</TableCell>
                  <TableCell className="hidden sm:table-cell">{po.items?.length || 0}</TableCell>
                  <TableCell className="hidden sm:table-cell font-medium">{formatCurrency(po.totalAmount)}</TableCell>
                  <TableCell className="hidden md:table-cell"><PriorityBadge priority={po.priority} /></TableCell>
                  <TableCell><Badge variant="outline" className={poStatusColors[po.status]}>{po.status?.replace(/_/g, ' ').toUpperCase()}</Badge></TableCell>
                  <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">{formatDate(po.createdAt)}</TableCell>
                  <TableCell className="hidden lg:table-cell" onClick={e => e.stopPropagation()}>
                    {(hasPermission('inventory.update') || isAdmin()) && po.status === 'draft' && <Button size="sm" variant="outline" className="h-7 text-xs mr-1" onClick={() => handleAction(po.id, 'approve')}>Approve</Button>}
                  </TableCell>
                </TableRow>
                {expandedPo === po.id && po.items?.length > 0 && po.items.map((item: any, i: number) => (
                  <TableRow key={`${po.id}-item-${i}`} className="bg-muted/20 hover:bg-muted/30">
                    <TableCell className="pl-12 text-xs text-muted-foreground" colSpan={3}>
                      <div className="flex items-center gap-2"><Box className="h-3 w-3" /><span className="font-medium text-foreground">{item.item?.name || item.description || 'Item'}</span>{item.item?.itemCode && <span className="text-muted-foreground">({item.item.itemCode})</span>}</div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell text-xs">
                      <span className="text-muted-foreground">{item.quantity} × {formatCurrency(item.unitCost)}</span>
                      <span className="ml-1 font-medium">= {formatCurrency((item.quantity || 0) * (item.unitCost || 0))}</span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell" /><TableCell className="hidden lg:table-cell" /><TableCell className="hidden lg:table-cell" /><TableCell className="hidden lg:table-cell" />
                  </TableRow>
                ))}
              </React.Fragment>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={handleDialogClose} size="wide">
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">New Purchase Order</h2><p className="text-sm text-muted-foreground">Create a new purchase order for inventory items.</p></div>
          <div className="grid gap-4 py-2">
            <div className="space-y-2"><Label>Supplier *</Label>
              <AsyncSearchableSelect
                value={form.supplier}
                onValueChange={v => setForm({ ...form, supplier: v })}
                fetchOptions={async () => {
                  const res = await api.get('/api/suppliers?limit=999');
                  if (res.success && res.data) {
                    return (Array.isArray(res.data) ? res.data : []).filter((s: any) => s.isActive !== false).map((s: any) => ({
                      value: s.id,
                      label: `${s.name} (${s.code})`,
                    }));
                  }
                  return [];
                }}
                placeholder="Select supplier..."
                searchPlaceholder="Search suppliers..."
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Priority *</Label><Select value={form.priority} onValueChange={v => setForm({ ...form, priority: v })}><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger><SelectContent><SelectItem value="low">Low</SelectItem><SelectItem value="medium">Medium</SelectItem><SelectItem value="high">High</SelectItem><SelectItem value="urgent">Urgent</SelectItem></SelectContent></Select></div>
              <DatePicker label="Expected Date" value={form.expectedDate || undefined} onChange={v => setForm({ ...form, expectedDate: v || '' })} />
            </div>
            <div className="space-y-2"><Label>Notes</Label><Textarea placeholder="Additional notes..." value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} /></div>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">Line Items *</Label>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={addLineItem}><Plus className="h-3.5 w-3.5 mr-1" />Add Item</Button>
              </div>
              {lineItems.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4 border border-dashed rounded-md">No line items added. Click &quot;Add Item&quot; to get started.</p>
              )}
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {lineItems.map((li, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_80px_100px_32px] gap-2 items-end">
                    <div className="space-y-1 min-w-0">
                      <Label className="text-xs text-muted-foreground">Item</Label>
                      <SearchableSelect
                        value={li.itemId}
                        onValueChange={v => {
                          updateLineItem(idx, 'itemId', v);
                          const selectedItem = inventoryItems.find((it: any) => it.id === v);
                          if (selectedItem) updateLineItem(idx, 'unitCost', String(selectedItem.unitCost || 0));
                        }}
                        options={inventoryItemOptions}
                        placeholder="Select item..."
                        searchPlaceholder="Search items..."
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Qty</Label>
                      <Input type="number" min="1" step="1" value={li.quantity} onChange={e => updateLineItem(idx, 'quantity', e.target.value)} className="h-8 text-sm" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Unit Cost</Label>
                      <Input type="number" min="0" step="0.01" value={li.unitCost} onChange={e => updateLineItem(idx, 'unitCost', e.target.value)} className="h-8 text-sm" />
                    </div>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => removeLineItem(idx)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                ))}
              </div>
              {lineItems.length > 0 && (
                <div className="flex justify-end pt-1 border-t">
                  <span className="text-sm font-semibold">Total: {formatCurrency(lineItemTotal)}</span>
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => handleDialogClose(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating ? 'Creating...' : 'Create PO'}</Button>
          </div>
        
      </ResponsiveDialog>
    </div>
  );
}
export function InventoryReceivingPage() {
  const { hasPermission, isAdmin } = useAuthStore();
  const [search, setSearch] = useState('');
  const [filterCondition, setFilterCondition] = useState<string>('all');
  const [filterCustody, setFilterCustody] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<any[]>([]);
  const [kpis, setKpis] = useState<any>({});
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [receiveLocation,setReceiveLocation]=useState('');const [receiveOptions,setReceiveOptions]=useState<any>(null);const [receiveOptionsError,setReceiveOptionsError]=useState(false);
  const [releaseLocation,setReleaseLocation]=useState('');const [releaseOptions,setReleaseOptions]=useState<any>(null);const [releaseOptionsError,setReleaseOptionsError]=useState(false);
  const [form, setForm] = useState({ purchaseOrder: '', itemId: '', quantity: '', condition: 'good', notes: '' });
  const [dispositionRecord, setDispositionRecord] = useState<any | null>(null);
  const [dispositionAction, setDispositionAction] = useState('');
  const [dispositionNotes, setDispositionNotes] = useState('');
  const [disposing, setDisposing] = useState(false);
  useEffect(()=>{if(!createOpen||!form.itemId)return;let cancelled=false;setReceiveOptions(null);setReceiveOptionsError(false);setReceiveLocation('');api.get<any>('/api/inventory/'+form.itemId+'/storage-options').then(res=>{if(cancelled)return;if(res.success)setReceiveOptions(res.data);else setReceiveOptionsError(true);}).catch(()=>{if(!cancelled)setReceiveOptionsError(true);});return()=>{cancelled=true;};},[createOpen,form.itemId]);
  useEffect(()=>{if(!dispositionRecord?.item?.id)return;let cancelled=false;setReleaseOptions(null);setReleaseOptionsError(false);setReleaseLocation(dispositionRecord.stockLocationId||'');api.get<any>('/api/inventory/'+dispositionRecord.item.id+'/storage-options').then(res=>{if(cancelled)return;if(res.success)setReleaseOptions(res.data);else setReleaseOptionsError(true);}).catch(()=>{if(!cancelled)setReleaseOptionsError(true);});return()=>{cancelled=true;};},[dispositionRecord]);
  const canReceiveInventory = isAdmin()
    || hasPermission('inventory.update')
    || hasPermission('inventory.stock_in')
    || hasPermission('inventory.manage');

  const fetchRecords = useCallback(async () => {
    try {
      const [recRes, poRes] = await Promise.all([
        api.get<any>('/api/receiving-records'),
        api.get<any>('/api/purchase-orders'),
      ]);
      if (recRes.success) { setRecords(recRes.data || []); setKpis(recRes.kpis || {}); }
      if (poRes.success) setPurchaseOrders(poRes.data || []);
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  const conditionColors: Record<string, string> = { good: 'bg-emerald-50 text-emerald-700 border-emerald-200', damaged: 'bg-amber-50 text-amber-700 border-amber-200', defective: 'bg-red-50 text-red-700 border-red-200' };
  const custodyColors: Record<string, string> = {
    stocked: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    quarantined: 'bg-amber-50 text-amber-700 border-amber-200',
    in_repair: 'bg-sky-50 text-sky-700 border-sky-200',
    returned_to_supplier: 'bg-slate-50 text-slate-700 border-slate-200',
    scrapped: 'bg-red-50 text-red-700 border-red-200',
  };
  const custodyLabels: Record<string, string> = {
    stocked: 'Stocked', quarantined: 'Quarantined', in_repair: 'In Repair',
    returned_to_supplier: 'Supplier Return', scrapped: 'Scrapped',
  };
  const resolutionLabels: Record<string, string> = {
    stock_as_is: 'Accepted after inspection', send_for_repair: 'Sent for repair',
    return_from_repair: 'Returned from repair', return_to_supplier: 'Returned to supplier', scrap: 'Scrapped',
  };
  const dispositionActions = (record: any) => record?.custodyStatus === 'quarantined'
    ? [
        { value: 'stock_as_is', label: 'Accept to Stock' },
        { value: 'send_for_repair', label: 'Send for Repair / Refurbishment' },
        { value: 'return_to_supplier', label: 'Return to Supplier' },
        { value: 'scrap', label: 'Scrap / Dispose' },
      ]
    : record?.custodyStatus === 'in_repair'
      ? [
          { value: 'return_from_repair', label: 'Return Refurbished Item to Stock' },
          { value: 'return_to_supplier', label: 'Return to Supplier' },
          { value: 'scrap', label: 'Scrap / Dispose' },
        ]
      : [];

  const filtered = records.filter((r: any) => {
    const matchSearch = r.po?.poNumber?.toLowerCase().includes(search.toLowerCase()) || r.item?.name?.toLowerCase().includes(search.toLowerCase()) || r.item?.itemCode?.toLowerCase().includes(search.toLowerCase());
    const matchCondition = filterCondition === 'all' || r.condition === filterCondition;
    const matchCustody = filterCustody === 'all' || r.custodyStatus === filterCustody;
    return matchSearch && matchCondition && matchCustody;
  });

  const kpiCards = [
    { label: 'Total GRNs', value: kpis.total || 0, icon: Download, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-400' },
    { label: 'Stocked', value: kpis.stocked || 0, icon: CheckCircle2, color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/30 dark:text-sky-400' },
    { label: 'Quarantined', value: kpis.quarantined || 0, icon: AlertTriangle, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400' },
    { label: 'In Repair', value: kpis.inRepair || 0, icon: Wrench, color: 'text-violet-600 bg-violet-50 dark:bg-violet-900/30 dark:text-violet-400' },
  ];

  const handleCreate = async () => {
    if (!form.purchaseOrder || !form.itemId || !form.quantity) { toast.error('PO, item, and quantity are required'); return; }
    if(!receiveOptions||receiveOptionsError){toast.error('Storage choices must load before receiving');return;}
    if(receiveOptions.primaryLocationId&&!receiveLocation){toast.error('Choose intended usable storage location');return;}
    setCreating(true);
    try {
      const res = await api.post(`/api/purchase-orders/${form.purchaseOrder}/receive`, {
        itemId: form.itemId,
        quantityReceived: parseFloat(form.quantity),
        ...(receiveLocation?{locationId:receiveLocation}:{}),
        condition: form.condition,
        notes: form.notes || null,
      });
      if (res.success) {
        toast.success(form.condition === 'good'
          ? 'Items received and usable inventory updated'
          : `Items received as ${form.condition}; usable stock was not increased`);
        setCreateOpen(false);
        setForm({ purchaseOrder: '', itemId: '', quantity: '', condition: 'good', notes: '' });
        fetchRecords();
      }
      else toast.error(res.error || 'Failed to receive items');
    } catch { toast.error('Failed to receive items'); } finally { setCreating(false); }
  };

  const handleDisposition = async () => {
    if (!dispositionRecord || !dispositionAction) { toast.error('Select a disposition action'); return; }
    const credit=['stock_as_is','return_from_repair'].includes(dispositionAction);
    if(credit&&(!releaseOptions||releaseOptionsError)){toast.error('Storage choices must load before release');return;}
    if(credit&&releaseOptions.primaryLocationId&&!releaseLocation){toast.error('Choose actual release location');return;}
    setDisposing(true);
    try {
      const res = await api.post(`/api/receiving-records/${dispositionRecord.id}/disposition`, {
        action: dispositionAction,
        ...(credit&&releaseLocation?{locationId:releaseLocation}:{}),
        notes: dispositionNotes || null,
      });
      if (res.success) {
        toast.success(res.stockCredited
          ? 'Receipt released to usable inventory'
          : dispositionAction === 'return_to_supplier'
            ? 'Returned to supplier; PO reopened for replacement receipt'
            : 'Receiving custody updated');
        setDispositionRecord(null);
        setDispositionAction('');
        setDispositionNotes('');
        fetchRecords();
      } else toast.error(res.error || 'Failed to update receiving custody');
    } catch { toast.error('Failed to update receiving custody'); } finally { setDisposing(false); }
  };

  const openDisposition = (record: any) => {
    const actions = dispositionActions(record);
    setDispositionRecord(record);
    setDispositionAction(actions[0]?.value || '');
    setDispositionNotes('');
  };

  // Get available PO items (approved/partially_received) for the create form
  const availablePOItems = purchaseOrders.filter((po: any) => ['approved', 'partially_received'].includes(po.status)).flatMap((po: any) =>
    (po.items || []).map((pi: any) => ({
      ...pi,
      poId: po.id,
      poNumber: po.poNumber,
      supplierName: po.supplier?.name || '',
      remaining: (pi.quantity || 0) - (pi.quantityReceived || 0),
    }))
  ).filter((pi: any) => pi.remaining > 0);

  return (
    <div className="page-content">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Receiving</h1><p className="text-muted-foreground mt-1">Receive delivered items and update inventory stock levels</p></div>
        {canReceiveInventory && <Button onClick={() => setCreateOpen(true)} className="bg-emerald-600 hover:bg-emerald-700 text-white"><Plus className="h-4 w-4 mr-2" />New GRN</Button>}
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpiCards.map(k => { const I = k.icon; return (
          <Card key={k.label} data-testid="inventory-summary-card" className="min-w-0 bg-card text-card-foreground border border-border/60 shadow-sm rounded-xl"><CardContent className="p-3 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"><div className={`h-8 w-8 sm:h-11 sm:w-11 shrink-0 rounded-xl ${k.color} flex items-center justify-center`}><I className="h-5 w-5" /></div><div className="min-w-0"><p className="text-lg sm:text-2xl font-bold [overflow-wrap:anywhere]">{k.value}</p><p className="text-xs text-muted-foreground break-words">{k.label}</p></div></div></CardContent></Card>
        ); })}
      </div>
      <div className="filter-row flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><Input placeholder="Search records..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" /></div>
        <Select value={filterCondition} onValueChange={setFilterCondition}><SelectTrigger className="w-44"><SelectValue placeholder="Condition" /></SelectTrigger><SelectContent><SelectItem value="all">All Conditions</SelectItem><SelectItem value="good">Good</SelectItem><SelectItem value="damaged">Damaged</SelectItem><SelectItem value="defective">Defective</SelectItem></SelectContent></Select>
        <Select value={filterCustody} onValueChange={setFilterCustody}><SelectTrigger className="w-44"><SelectValue placeholder="Custody" /></SelectTrigger><SelectContent><SelectItem value="all">All Custody</SelectItem><SelectItem value="stocked">Stocked</SelectItem><SelectItem value="quarantined">Quarantined</SelectItem><SelectItem value="in_repair">In Repair</SelectItem><SelectItem value="returned_to_supplier">Supplier Return</SelectItem><SelectItem value="scrapped">Scrapped</SelectItem></SelectContent></Select>
      </div>
      <Card className="border-0 shadow-sm">
        <div className="overflow-x-auto rounded border">
          <Table><TableHeader><TableRow><TableHead>PO #</TableHead><TableHead className="hidden sm:table-cell">Supplier</TableHead><TableHead>Item</TableHead><TableHead className="hidden sm:table-cell">Qty</TableHead><TableHead>Condition</TableHead><TableHead>Custody</TableHead><TableHead className="hidden md:table-cell">Received By</TableHead><TableHead className="hidden lg:table-cell">Date</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader><TableBody>
            {loading ? (<TableRow><TableCell colSpan={9} className="h-48 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></TableCell></TableRow>) : filtered.length === 0 ? (
              <TableRow><TableCell colSpan={9} className="h-48"><EmptyState icon={Download} title="No receiving records found" description="Records will appear once items are received against purchase orders." /></TableCell></TableRow>
            ) : filtered.map((r: any) => (
              <TableRow key={r.id} className="hover:bg-muted/30">
                <TableCell><Badge variant="outline" className="font-mono text-xs">{r.po?.poNumber || '-'}</Badge></TableCell>
                <TableCell className="hidden sm:table-cell font-medium">{r.po?.supplier?.name || '-'}</TableCell>
                <TableCell className="font-medium">{r.item?.name || '-'}</TableCell>
                <TableCell className="hidden sm:table-cell font-medium">{r.quantityReceived}</TableCell>
                <TableCell><Badge variant="outline" className={conditionColors[r.condition]}>{r.condition?.toUpperCase()}</Badge></TableCell>
                <TableCell><div className="space-y-1"><Badge variant="outline" className={custodyColors[r.custodyStatus] || ''}>{custodyLabels[r.custodyStatus] || r.custodyStatus || '-'}</Badge>{r.resolution && <div className="text-[11px] text-muted-foreground" title={[resolutionLabels[r.resolution], r.dispositionedBy?.fullName, r.dispositionNotes].filter(Boolean).join(' · ')}>{resolutionLabels[r.resolution] || r.resolution}</div>}</div></TableCell>
                <TableCell className="hidden md:table-cell text-xs text-muted-foreground">{r.receivedBy?.fullName || '-'}</TableCell>
                <TableCell className="hidden lg:table-cell text-xs text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
                <TableCell className="text-right">{canReceiveInventory && ['quarantined', 'in_repair'].includes(r.custodyStatus) ? <Button size="sm" variant="outline" onClick={() => openDisposition(r)}>Disposition</Button> : <span className="text-xs text-muted-foreground">{r.resolution ? 'Resolved' : '-'}</span>}</TableCell>
              </TableRow>
            ))}
          </TableBody></Table>
        </div>
      </Card>
      <ResponsiveDialog open={createOpen} onOpenChange={setCreateOpen}>
        
          <div className="space-y-1.5 mb-4"><h2 className="text-lg font-semibold leading-none tracking-tight">New Goods Receipt Note</h2><p className="text-sm text-muted-foreground">Record received items against a purchase order.</p></div>
          <div className="grid gap-4 py-2">
            <div className="space-y-2"><Label>PO *</Label>
              <SearchableSelect
                value={form.purchaseOrder && form.itemId ? `${form.purchaseOrder}::${form.itemId}` : ''}
                onValueChange={v => {
                  const [poId, itemId] = v.split('::');
                  setForm({ ...form, purchaseOrder: poId || '', itemId: itemId || '', quantity: '' });
                }}
                options={availablePOItems.map((pi: any) => ({
                  value: `${pi.poId}::${pi.itemId}`,
                  label: `${pi.poNumber} — ${pi.item?.name || 'Item'} (${pi.item?.itemCode || 'no code'}) · remaining ${pi.remaining}`,
                }))}
                placeholder="Select PO item..."
                searchPlaceholder="Search PO or item..."
              />
            </div>
            {form.purchaseOrder && form.itemId && <div className="text-xs text-muted-foreground bg-muted rounded-md p-2">Item: {availablePOItems.find((pi: any) => pi.itemId === form.itemId && pi.poId === form.purchaseOrder)?.item?.name || 'Select an item'} — Remaining: {availablePOItems.find((pi: any) => pi.itemId === form.itemId && pi.poId === form.purchaseOrder)?.remaining || 0}</div>}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Quantity *</Label><Input type="number" min="0.001" step="0.001" max={availablePOItems.find((pi: any) => pi.itemId === form.itemId && pi.poId === form.purchaseOrder)?.remaining || undefined} placeholder="10" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></div>
              <div className="space-y-2"><Label>Condition</Label><Select value={form.condition} onValueChange={v => setForm({ ...form, condition: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="good">Good</SelectItem><SelectItem value="damaged">Damaged</SelectItem><SelectItem value="defective">Defective</SelectItem></SelectContent></Select></div>
            </div>
            {form.itemId&&(receiveOptionsError?<p role="alert" className="text-sm text-destructive">Could not load storage locations. Reopen the receipt and retry.</p>:!receiveOptions?<p className="text-sm text-muted-foreground">Loading storage locations…</p>:receiveOptions.primaryLocationId?<div className="space-y-2"><Label>Intended usable storage *</Label><SearchableSelect value={receiveLocation} onValueChange={setReceiveLocation} options={receiveOptions.locations.map((l:any)=>({value:l.id,label:l.name+' — '+l.availableQty+' available'}))} placeholder="Select warehouse"/><p className="text-xs text-muted-foreground">Damaged or defective receipts remain quarantined until a separate stock release.</p></div>:<p className="text-xs text-muted-foreground">Legacy item has no registered primary location; receipt remains unassigned.</p>)}
            <div className="space-y-2"><Label>Notes</Label><Textarea placeholder="Any observations, discrepancies, or special instructions..." value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} /></div>
          </div>
          <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating||!receiveOptions||receiveOptionsError||(!!receiveOptions.primaryLocationId&&!receiveLocation)} className="bg-emerald-600 hover:bg-emerald-700 text-white">{creating ? 'Receiving...' : 'Receive Items'}</Button>
          </div>
        
      </ResponsiveDialog>

      <ResponsiveDialog open={Boolean(dispositionRecord)} onOpenChange={(open) => { if (!open) setDispositionRecord(null); }}>
        <div className="space-y-1.5 mb-4">
          <h2 className="text-lg font-semibold leading-none tracking-tight">Receiving Disposition</h2>
          <p className="text-sm text-muted-foreground">Decide how quarantined or repaired stock should leave quality hold.</p>
        </div>
        {dispositionRecord && <div className="grid gap-4 py-2">
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <div className="font-medium">{dispositionRecord.item?.name || 'Item'} · {dispositionRecord.quantityReceived}</div>
            <div className="mt-1 text-xs text-muted-foreground">{dispositionRecord.po?.poNumber || 'PO'} · {custodyLabels[dispositionRecord.custodyStatus] || dispositionRecord.custodyStatus}</div>
          </div>
          <div className="space-y-2">
            <Label>Disposition Action</Label>
            <Select value={dispositionAction} onValueChange={setDispositionAction}>
              <SelectTrigger><SelectValue placeholder="Select action" /></SelectTrigger>
              <SelectContent>{dispositionActions(dispositionRecord).map(action => <SelectItem key={action.value} value={action.value}>{action.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Inspection / Disposition Notes</Label>
            <Textarea value={dispositionNotes} onChange={e => setDispositionNotes(e.target.value)} rows={3} placeholder="Inspection result, supplier return reference, repair vendor, scrap reason, or release justification..." />
          </div>
          {['stock_as_is','return_from_repair'].includes(dispositionAction)&&(releaseOptionsError?<p role="alert" className="text-sm text-destructive">Storage choices unavailable.</p>:!releaseOptions?<p>Loading locations…</p>:releaseOptions.primaryLocationId?<div className="space-y-2"><Label>Actual release location *</Label><SearchableSelect value={releaseLocation} onValueChange={setReleaseLocation} options={releaseOptions.locations.map((l:any)=>({value:l.id,label:l.name}))} placeholder="Choose storage location"/></div>:null)}
          {['stock_as_is', 'return_from_repair'].includes(dispositionAction) && <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">This action will add the full received quantity to usable inventory and write a stock ledger movement.</div>}
          {dispositionAction === 'send_for_repair' && <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">Stock stays outside usable inventory until the repaired receipt is explicitly returned to stock.</div>}
        </div>}
        <div className="flex flex-col-reverse gap-2 mt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setDispositionRecord(null)}>Cancel</Button>
          <Button onClick={handleDisposition} disabled={disposing || !dispositionAction || (['stock_as_is','return_from_repair'].includes(dispositionAction)&&(!releaseOptions||releaseOptionsError||(!!releaseOptions.primaryLocationId&&!releaseLocation)))}>{disposing ? 'Updating...' : 'Confirm Disposition'}</Button>
        </div>
      </ResponsiveDialog>
    </div>
  );
}

// ============================================================================
// IoT SUBPAGES
// ============================================================================

