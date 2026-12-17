import { runRepeatPatternSuite } from './repeat-pattern-suite'

// The machine's own time zone (whatever the developer or CI runner uses).
runRepeatPatternSuite({ zone: 'the system time zone' })
