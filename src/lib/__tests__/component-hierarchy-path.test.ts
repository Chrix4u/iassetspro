import { describe, expect, it } from 'vitest';
import { resolveComponentHierarchyPath, type ComponentHierarchyNode } from '@/lib/component-hierarchy-path';

const part: ComponentHierarchyNode = { id: 'part', parentId: 'sub', componentCode: 'M-01-P01', name: 'Bearing' };
const ancestors: ComponentHierarchyNode[] = [
  { id: 'sub', parentId: 'assembly', componentCode: 'M-01-S01', name: 'Drive assembly' },
  { id: 'assembly', parentId: null, componentCode: 'M-01-A01', name: 'Drive' },
];

describe('component hierarchy path verification', () => {
  it('returns the full root-to-parent path for a valid hierarchy', () => {
    expect(resolveComponentHierarchyPath(part, ancestors)).toEqual({
      complete: true, issue: null, path: [
        { id: 'assembly', componentCode: 'M-01-A01', name: 'Drive' },
        { id: 'sub', componentCode: 'M-01-S01', name: 'Drive assembly' },
      ],
    });
  });
  it('fails closed for missing parents and cycles', () => {
    expect(resolveComponentHierarchyPath(part, [])).toMatchObject({ complete: false, issue: 'missing_parent' });
    expect(resolveComponentHierarchyPath(part, [
      { id: 'sub', parentId: 'part', componentCode: 'M-01-S01', name: 'Cycle' },
    ])).toMatchObject({ complete: false, issue: 'cycle' });
  });
  it('flags ancestry beyond the configured traversal bound', () => {
    expect(resolveComponentHierarchyPath({ ...part, parentId: 'a' }, [
      { id: 'a', parentId: 'b', componentCode: 'a', name: 'a' },
      { id: 'b', parentId: 'c', componentCode: 'b', name: 'b' },
      { id: 'c', parentId: null, componentCode: 'c', name: 'c' },
    ], 2)).toMatchObject({ complete: false, issue: 'depth_exceeded' });
  });
});
