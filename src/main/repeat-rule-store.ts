import { canonicalJson } from '../shared/hidden-tasks'
import { readRepeatRule, repeatRuleKey, type RepeatRule } from '../shared/pro/prefs'
import { isProEnabled } from '../shared/pro/settings'
import { repeatPatternKey } from '../shared/repeat-pattern'
import { loadConfig } from './config'
import { CompletedRepeats, type RepeatRules } from './offline/completed-repeats'
import type { RepeatServices } from './offline/task-update-send'
import { getSyncedPrefs, setSyncedPreferences, storedRepeatPattern } from './synced-preferences'

// Pro's repeat rules (the synced preference `repeat_rule.<taskId>`, cross-app semantics 21.13) as
// completing a task reads and changes them, and the one `RepeatServices` every sender of a
// completion shares: the windows' writes, Quick View and the replay.

const storedRule = (taskId: number): RepeatRule | null => readRepeatRule(getSyncedPrefs().values[repeatRuleKey(taskId)])

export const repeatRules: RepeatRules = {
  of: (taskId) => (taskId > 0 && isProEnabled(loadConfig(), 'availability') ? storedRule(taskId) : null),

  apply(taskId, rule, next) {
    // At the end the repeat goes off, and the set days with it.
    const pattern = next === null ? storedRepeatPattern(taskId) : null
    setSyncedPreferences({ [repeatRuleKey(taskId)]: next, ...(pattern ? { [repeatPatternKey(taskId)]: null } : {}) })
    return { before: rule, after: next, pattern }
  },

  restore(taskId, undo) {
    if (canonicalJson(storedRule(taskId)) !== canonicalJson(undo.after)) return
    setSyncedPreferences({
      [repeatRuleKey(taskId)]: undo.before,
      ...(undo.pattern && !storedRepeatPattern(taskId) ? { [repeatPatternKey(taskId)]: undo.pattern } : {}),
    })
  },
}

/** The repeating tasks completed lately, for Undo. */
export const completedRepeats = new CompletedRepeats()

export const repeatServices: Required<RepeatServices> = { repeatPattern: (taskId) => storedRepeatPattern(taskId), repeatRules, completedRepeats }
