/** The Repairs machine register defines a machine as an active top-level asset.
 * Components remain available for repair diagnosis, not weekly machine totals. */
export const productionMachineWhere = {
  parentId: null,
  isActive: true,
  status: { notIn: ['decommissioned', 'disposed'] },
};
export function isProductionMachine(asset: { parentId: string | null; isActive: boolean; status: string }): boolean {
  return asset.parentId === null && asset.isActive && !productionMachineWhere.status.notIn.includes(asset.status);
}
