import { runRepeatPatternSuite } from './repeat-pattern-suite'

// UTC+13 in October: local mornings are still "yesterday" in UTC.
process.env.TZ = 'Pacific/Auckland'
runRepeatPatternSuite({ zone: 'Pacific/Auckland', expectedOffsetMinutesInOctober: -780 })
