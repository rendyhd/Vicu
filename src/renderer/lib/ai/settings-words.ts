import { t, type TranslationKey } from '../../../shared/i18n'
import { featureNeedsKind, featureProblem, type FeatureNeedsKind, type ModelFeature } from '../../../shared/ai/settings'
import type { ConnectionTestResult, ModelCapabilities } from '../../../shared/ai/types'

// The assistant settings' texts that the shared rules and the fixture hold in English, written in
// the language shown (semantics 28). `settings-words.test.ts` keeps the catalog's English equal.

const NEEDS: Record<FeatureNeedsKind, TranslationKey> = {
  dictationStructured: 'settings.assistant.needs.dictationStructured',
  askStructured: 'settings.assistant.needs.askStructured',
  askTools: 'settings.assistant.needs.askTools',
}

/** The plain reason a model cannot run a feature. */
export function featureNeedsText(feature: ModelFeature, caps?: ModelCapabilities): string {
  return t(NEEDS[featureNeedsKind(feature, caps)])
}

/** Why a test result does not let a model run the feature, or null when it does. */
export function featureProblemText(feature: ModelFeature, result: ConnectionTestResult | string): string | null {
  return featureProblem(feature, result, featureNeedsText)
}

/** A provider in the list: a brand as it is, the typed kind in the language shown. */
export function providerName(preset: { id: string; name: string }): string {
  return preset.id === 'other' ? t('settings.assistant.providerOther') : preset.name
}

const HIGHER_PRECISION = ' (higher precision)'

/** A speech model's name: the model's own name, with "higher precision" in the language shown. */
export function speechModelLabel(model: { label: string }): string {
  if (!model.label.endsWith(HIGHER_PRECISION)) return model.label
  return t('settings.assistant.speech.higherPrecision', { model: model.label.slice(0, -HIGHER_PRECISION.length) })
}

/** The help under the address field of a typed provider. */
export function addressHelpText(): string {
  return t('settings.assistant.addressHelp')
}
