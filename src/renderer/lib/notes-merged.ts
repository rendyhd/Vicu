// What the app says when a notes edit met a change made on another device and both versions were
// kept (description format, "Notes changed in two places"). Only the catalog is imported, so the
// Quick View window can use it as well.
import { t } from '../../shared/i18n'

export const notesMergedMessage = (): string => t('notes.mergedElsewhere')
