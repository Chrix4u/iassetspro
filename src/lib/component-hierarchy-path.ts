export type ComponentHierarchyNode = {
  id: string;
  parentId: string | null;
  componentCode: string;
  name: string;
};

export type ComponentHierarchyPath = {
  complete: boolean;
  path: Array<Pick<ComponentHierarchyNode, 'id' | 'componentCode' | 'name'>>;
  issue: 'missing_parent' | 'cycle' | 'depth_exceeded' | null;
};

/** Resolve a component's ancestry only from same-machine records supplied by the caller. */
export function resolveComponentHierarchyPath(
  component: ComponentHierarchyNode,
  ancestors: readonly ComponentHierarchyNode[],
  maxDepth = 12,
): ComponentHierarchyPath {
  const byId = new Map(ancestors.map((node) => [node.id, node]));
  const visited = new Set([component.id]);
  const path: ComponentHierarchyPath['path'] = [];
  let parentId = component.parentId;
  while (parentId) {
    if (visited.has(parentId)) return { complete: false, path, issue: 'cycle' };
    if (path.length >= maxDepth) return { complete: false, path, issue: 'depth_exceeded' };
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) return { complete: false, path, issue: 'missing_parent' };
    path.unshift({ id: parent.id, componentCode: parent.componentCode, name: parent.name });
    parentId = parent.parentId;
  }
  return { complete: true, path, issue: null };
}
