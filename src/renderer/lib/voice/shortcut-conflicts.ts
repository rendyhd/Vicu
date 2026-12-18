import { t, type TranslationKey } from '../../../shared/i18n'
import { parseAccelerator, type ParsedAccelerator } from '../accelerator'

// What else a key combination already does in Vicu, so Settings can say why a voice shortcut
// would not work. Pure.

interface HotkeyConfig {
  quick_entry_enabled?: boolean
  quick_entry_hotkey?: string
  quick_view_enabled?: boolean
  quick_view_hotkey?: string
}

/** The app's own shortcuts with the platform's main modifier (Settings, Keyboard Shortcuts; the menus). */
const APP_SHORTCUTS: Array<{ keys: string; name: TranslationKey }> = [
  { keys: 'Mod+N', name: 'voice.conflict.names.newTask' },
  { keys: 'Mod+V', name: 'voice.conflict.names.newTaskFromClipboard' },
  { keys: 'Mod+K', name: 'voice.conflict.names.completeTask' },
  { keys: 'Mod+D', name: 'voice.conflict.names.duplicateTask' },
  { keys: 'Mod+T', name: 'voice.conflict.names.dueToday' },
  { keys: 'Mod+Enter', name: 'voice.conflict.names.saveAndClose' },
  { keys: 'Mod+R', name: 'voice.conflict.names.refresh' },
  { keys: 'Mod+Shift+R', name: 'voice.conflict.names.reload' },
  { keys: 'Mod+Shift+C', name: 'voice.conflict.names.comments' },
  { keys: 'Mod+Shift+N', name: 'voice.conflict.names.newEvent' },
  { keys: 'Mod+P', name: 'voice.conflict.names.print' },
  // Pro (plan 7.1.11); they act only while Pro is on.
  { keys: 'Mod+Shift+O', name: 'voice.conflict.names.focusPro' },
  { keys: 'Mod+Shift+F', name: 'voice.conflict.names.flagPro' },
  { keys: 'Mod+Shift+M', name: 'voice.conflict.names.importPro' },
  { keys: 'Mod+I', name: 'voice.conflict.names.inspectorPro' },
  { keys: 'Mod+,', name: 'voice.conflict.names.settings' },
]

function same(a: ParsedAccelerator, b: ParsedAccelerator): boolean {
  return a.ctrl === b.ctrl && a.meta === b.meta && a.alt === b.alt && a.shift === b.shift && a.key.toLowerCase() === b.key.toLowerCase()
}

/** A sentence naming what the voice shortcut clashes with, or null when nothing does. */
export function voiceHotkeyConflict(hotkey: string, config: HotkeyConfig, isMac: boolean): string | null {
  const voice = parseAccelerator(hotkey, isMac)
  if (!voice) return null
  const globals: Array<{ spec?: string; on?: boolean; name: string }> = [
    { spec: config.quick_entry_hotkey, on: config.quick_entry_enabled, name: t('voice.conflict.quickEntry') },
    { spec: config.quick_view_hotkey, on: config.quick_view_enabled, name: t('voice.conflict.quickView') },
  ]
  for (const global of globals) {
    const other = global.on ? parseAccelerator(global.spec, isMac) : null
    if (other && same(voice, other)) return t('voice.conflict.hotkey', { name: global.name })
  }
  for (const shortcut of APP_SHORTCUTS) {
    const other = parseAccelerator(shortcut.keys.replace('Mod', isMac ? 'Command' : 'Ctrl'), isMac)
    if (other && same(voice, other)) return t('voice.conflict.shortcut', { name: t(shortcut.name) })
  }
  return null
}
