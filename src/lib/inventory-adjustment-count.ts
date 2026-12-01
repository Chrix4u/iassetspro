import { reject } from '@/lib/inventory-relocation';
const gains = ['gain','return'];
const losses = ['loss','damage','write_off'];
export function parseInventoryCount(body: unknown) {
  if (!body || typeof body !== 'object') return reject(400,'Adjustment details required');
  const { itemId,type,expectedStock,countedStock,reason,notes } = body as Record<string,unknown>;
  if (typeof itemId !== 'string' || !itemId.trim() || typeof type !== 'string' || ![...gains,...losses,'correction'].includes(type)) return reject(400,'Select an item and a valid adjustment type');
  if (typeof expectedStock !== 'number' || typeof countedStock !== 'number' || !Number.isFinite(expectedStock) || !Number.isFinite(countedStock) || expectedStock < 0 || countedStock < 0 || expectedStock === countedStock) return reject(400,'Enter distinct non-negative current and counted quantities');
  if ((gains.includes(type) && countedStock < expectedStock) || (losses.includes(type) && countedStock > expectedStock)) return reject(400,'Count direction does not match adjustment type');
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 2000) return reject(400,'A reason of up to 2000 characters is required');
  return { itemId,type,expectedStock,countedStock,quantity:Math.abs(countedStock-expectedStock),reason:reason.trim(),notes:typeof notes==='string'?notes.trim().slice(0,2000)||null:null };
}
