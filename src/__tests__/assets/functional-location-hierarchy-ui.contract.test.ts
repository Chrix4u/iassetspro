import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const hierarchyPagePath = resolve(process.cwd(), 'src/components/modules/FunctionalLocationHierarchyPage.tsx')
const pickerPath = resolve(process.cwd(), 'src/components/assets/FunctionalLocationPicker.tsx')
const commissioningPanelPath = resolve(process.cwd(), 'src/components/assets/HierarchyCommissioningPanel.tsx')
const commissioningFormPath = resolve(process.cwd(), 'src/components/assets/HierarchyCommissioningForm.tsx')
const appPath = resolve(process.cwd(), 'src/components/EAMApp.tsx')

describe('functional-location Phase 2 UI contract', () => {
  it('provides a dedicated hierarchy workspace and reusable location picker', () => {
    expect(existsSync(hierarchyPagePath)).toBe(true)
    expect(existsSync(pickerPath)).toBe(true)
  })

  it('uses stable draft identities and keeps the create action outside the scrolling form', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain('key={level.draftId}')
    expect(source).not.toContain('key={`${index}-${level.label}`}')
    expect(source).toContain('nextLevelDraftId.current++')
    expect(source).toContain("width: 'calc(100dvw - 32px)', maxWidth: 'min(760px, calc(100dvw - 32px))', minWidth: 0, maxHeight: 'calc(100dvh - 32px)', boxSizing: 'border-box'")
    expect(source).toContain('data-testid="hierarchy-system-body" className="min-h-0 flex-1')
    expect(source).toContain('data-testid="hierarchy-system-footer" className="shrink-0')
    expect(source).toContain('.map(({ label, codePrefix, isRequired, allowAssetAssignment })')
  })

  it('loads hierarchy systems, functional locations, and coded location paths', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain("/api/hierarchy-systems")
    expect(source).toContain("/api/functional-locations")
    expect(source).toContain("/path")
    expect(source).toContain('Location Code')
    expect(source).toContain('Functional Locations')
  })

  it('uses the exact persisted API contract for systems and locations', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    const picker = readFileSync(pickerPath, 'utf8')
    expect(source).toContain('hierarchySystemId=${encodeURIComponent(systemId)}&status=active')
    expect(source).toContain('codeSeparator: systemForm.separator')
    expect(source).toContain('locationCode: locationForm.code.trim() || undefined')
    expect(source).toContain("selectedSystem.purpose || 'functional_location'")
    expect(source).not.toContain('labelPlural')
    expect(picker).toContain("new URLSearchParams({ status: 'active' })")
    expect(picker).toContain("if (hierarchySystemId) params.set('hierarchySystemId', hierarchySystemId)")
    expect(picker).toContain('location.hierarchyLevel?.allowAssetAssignment')
  })

  it('lets the picker use the functional-location API primary-system default without hierarchy-view permission', () => {
    const picker = readFileSync(pickerPath, 'utf8')
    expect(picker).not.toContain("api.get<HierarchySystem[]>('/api/hierarchy-systems')")
    expect(picker).not.toContain('resolvedSystemId')
    expect(picker).not.toContain('No hierarchy configured')
  })

  it('keeps location, equipment, and machine structures visibly separate', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain('Functional Locations')
    expect(source).toContain('Equipment Structure')
    expect(source).toContain('Machine Structure')
  })

  it('renders the registered machine hierarchy before commissioning controls', () => {
    expect(existsSync(commissioningFormPath)).toBe(true)
    const source = readFileSync(commissioningPanelPath, 'utf8')
    expect(source).toContain("import { MachineVisualExplorer } from '@/components/digital-twin/MachineVisualExplorer'")
    expect(source).toContain("/api/assets/${encodeURIComponent(assetId)}")
    expect(source).toContain('Registered machine structure')
    expect(source).toContain('<MachineVisualExplorer')
    expect(source).toContain('<HierarchyCommissioningForm')
  })

  it('keeps hierarchy-definition management separate from functional-location management', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain("const canManageHierarchy = isAdmin() || hasPermission('assets.hierarchy.manage')")
    expect(source).toContain("const canManageLocations = isAdmin() || hasPermission('assets.functional_locations.manage')")
    expect(source).not.toContain("const canManageLocations = canManageHierarchy || hasPermission('assets.functional_locations.manage')")
  })

  it('routes Assets → Hierarchy to the dedicated workspace and names it clearly', () => {
    const source = readFileSync(appPath, 'utf8')
    expect(source).toContain("'assets-hierarchy': 'Asset & Location Hierarchy'")
    expect(source).toContain("'assets-hierarchy': () => import('./modules/FunctionalLocationHierarchyPage').then(m => m.default)")
  })

  it('picker displays code plus breadcrumb and supports assignable-location filtering', () => {
    const source = readFileSync(pickerPath, 'utf8')
    expect(source).toContain('allowAssetAssignment')
    expect(source).toContain('locationCode')
    expect(source).toContain('breadcrumb')
  })

  it('picker cannot offer a different-plant location when an asset plant is supplied', () => {
    const source = readFileSync(pickerPath, 'utf8')
    expect(source).toContain('!plantId || location.plantId === plantId')
  })

  it('machine hierarchy commissioning mirrors the server create-permission contract', () => {
    const source = readFileSync(commissioningFormPath, 'utf8')
    expect(source).toContain("hasPermission('digital_twin.manage')")
    expect(source).toContain("hasPermission('assets.hierarchy')")
    expect(source).toContain("hasPermission('assets.create') || hasPermission('assemblies.create')")
    expect(source).toContain('You can view machine structure, but you do not have permission to commission hierarchy nodes.')
  })

  it('standalone machine commissioning loads every existing node before enabling imports', () => {
    const source = readFileSync(commissioningFormPath, 'utf8')
    expect(source).toContain('/api/component-registry?assetId=${encodeURIComponent(assetId)}&page=${page}&limit=${COMPONENT_PAGE_SIZE}')
    expect(source).toContain('providedExistingComponents ?? loadedExistingComponents')
    expect(source).toContain('validationUnavailable = existingLoading || Boolean(existingLoadError)')
    expect(source).toContain('disabled={importing || validationUnavailable || parsed.length === 0 || validation.length > 0}')
    expect(source).toContain('if (providedExistingComponents === undefined) await loadExistingComponents()')
  })
})

describe('hierarchy editing shortcuts', () => {
  it('reuses the admin-only settings editor with the selected hierarchy and location', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    const settings = readFileSync(resolve(process.cwd(), 'src/components/modules/FunctionalLocationSettingsPage.tsx'), 'utf8')
    expect(source).toContain('const canOpenHierarchySettings = isAdmin()')
    expect(source).toContain("navigate('settings-hierarchy', { hierarchySystemId: selectedSystem.id })")
    expect(source).toContain("navigate('settings-hierarchy', { hierarchySystemId: selectedLocation.hierarchySystemId, locationSearch: selectedLocation.locationCode })")
    expect(settings).toContain("useState(() => pageParams.hierarchySystemId || '')")
    expect(settings).toContain("useState(() => pageParams.locationSearch || '')")
    expect(settings).toContain('codeReview:confirm?codePreview?.digest')
  })
  it('does not offer an invalid child at the last hierarchy level', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain("No eligible child level.")
    expect(source).toContain('level.order > (selectedLocation.hierarchyLevel?.order ?? Number.MAX_SAFE_INTEGER)')
    expect(source).not.toContain('|| orderedLevels[orderedLevels.length - 1]')
  })
  it('keeps the location creation footer outside the mobile scrolling body', () => {
    const source = readFileSync(hierarchyPagePath, 'utf8')
    expect(source).toContain('data-testid="functional-location-create-dialog"')
    expect(source).toContain('max-h-[calc(100dvh-2rem)]')
    expect(source).toContain('flex-1 gap-4 overflow-y-auto overflow-x-hidden')
    expect(source).toContain('DialogFooter className="shrink-0 flex-row flex-wrap')
  })
})
