// Global shortcut accelerators ("Control+Alt+Space") and how they're shown (⌃⌥Space).
export const DEFAULT_HOTKEY = 'Control+Alt+Space'
const SYMBOL: Record<string, string> = { Command: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧' }
const SPECIAL: Record<string, string> = { ' ': 'Space', Enter: 'Return', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', '+': 'Plus' }

export const showHotkey = (acc: string) => acc.split('+').map((p) => SYMBOL[p] ?? p).join('')

/** The accelerator for a key press, or null while only modifiers are down or none is held. */
export function hotkeyFromEvent(e: { key: string; code?: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): string | null {
  // ⌥ changes e.key ("å" for ⌥A), so letters and digits come from the physical key.
  const fromCode = e.code && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.code && /^Digit\d$/.test(e.code) ? e.code.slice(5) : null
  const key = SPECIAL[e.key] ?? fromCode ?? (/^[a-z0-9]$/i.test(e.key) ? e.key.toUpperCase() : /^F([1-9]|1\d|2[0-4])$/.test(e.key) ? e.key : null)
  if (!key) return null
  const mods = [e.metaKey && 'Command', e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean) as string[]
  if (!mods.length || (mods.length === 1 && mods[0] === 'Shift')) return null
  return [...mods, key].join('+')
}

export const validHotkey = (acc: unknown): acc is string =>
  typeof acc === 'string' && (acc === '' || /^(?:(?:Command|Control|Alt|Shift)\+)+(?:[A-Z0-9]|F\d{1,2}|Space|Return|Backspace|Delete|Tab|Up|Down|Left|Right|Home|End|PageUp|PageDown|Plus)$/.test(acc))
