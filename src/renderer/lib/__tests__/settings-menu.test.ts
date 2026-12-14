import { describe, expect, it } from 'vitest'
import {
  currentSectionIndex,
  SECTION_READ_OFFSET,
  SETTINGS_CONTENT_MIN,
  SETTINGS_GROUPS,
  SETTINGS_MENU_WIDTH,
  settingsGroups,
  settingsMenuInSidebar,
  settingsTabLabel,
} from '../settings-menu'

describe('settings menu', () => {
  it('lists every tab once', () => {
    const keys = SETTINGS_GROUPS.flatMap((g) => g.tabs.map((t) => t.key))
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toHaveLength(8)
    expect(settingsTabLabel('integrations')).toBe('Quick Entry / View')
  })

  it('ends with About, below a divider without a heading', () => {
    const last = SETTINGS_GROUPS.at(-1)!
    expect(last.label).toBe('')
    expect(last.tabs.map((t) => t.key)).toEqual(['about'])
    expect(settingsTabLabel('about')).toBe('About')
  })

  it('offers every tab on the desktop and leaves out the tabs of features the web lacks', () => {
    const keys = (host: { assistant: boolean; quickWindows: boolean }) => settingsGroups(host).flatMap((g) => g.tabs.map((t) => t.key))
    expect(settingsGroups({ assistant: true, quickWindows: true })).toEqual(SETTINGS_GROUPS)
    expect(keys({ assistant: false, quickWindows: false })).toEqual(['general', 'projects', 'notifications', 'pro', 'shortcuts', 'about'])
    expect(keys({ assistant: true, quickWindows: false })).toContain('assistant')
    expect(keys({ assistant: false, quickWindows: true })).toContain('integrations')
  })

  it('moves into the sidebar only when the column and the settings do not fit', () => {
    const fits = SETTINGS_MENU_WIDTH + SETTINGS_CONTENT_MIN
    expect(settingsMenuInSidebar(0)).toBe(false)
    expect(settingsMenuInSidebar(fits - 1)).toBe(true)
    expect(settingsMenuInSidebar(fits)).toBe(false)
    // The smallest window (800 px) with the default sidebar (240 px) and splitter.
    expect(settingsMenuInSidebar(800 - 240 - 4)).toBe(true)
    // The default window (1280 px).
    expect(settingsMenuInSidebar(1280 - 240 - 4)).toBe(false)
  })

  it('follows the last heading above the reading line', () => {
    expect(currentSectionIndex([], false)).toBe(-1)
    expect(currentSectionIndex([200, 600], false)).toBe(0)
    expect(currentSectionIndex([-400, SECTION_READ_OFFSET, 500], false)).toBe(1)
    expect(currentSectionIndex([-900, -300, 300], true)).toBe(2)
  })
})
