import { describe, expect, it } from 'vitest'
import { AI_MESSAGES, PROVIDER_PRESETS, SPEECH } from '../../../../shared/ai/contract'
import { featureNeeds, featureProblem, type ModelFeature } from '../../../../shared/ai/settings'
import type { ConnectionTestResult, ModelCapabilities } from '../../../../shared/ai/types'
import { addressHelpText, featureNeedsText, featureProblemText, providerName, speechModelLabel } from '../settings-words'

// Contract section 28: the catalog's English is the English of the rules and of the fixture.

describe('assistant settings texts in English equal the rules and the fixture', () => {
  const features: ModelFeature[] = ['dictation', 'ask']
  const capabilities: Array<ModelCapabilities | undefined> = [
    undefined,
    { structured: null, tools: false },
    { structured: null, tools: true },
    { structured: 'json_schema', tools: false },
    { structured: 'prompt', tools: true },
  ]

  it('why a model cannot run a feature', () => {
    for (const feature of features) {
      for (const caps of capabilities) expect(featureNeedsText(feature, caps)).toBe(featureNeeds(feature, caps))
    }
  })

  it('the problem a test result gives', () => {
    const result = (structured: boolean, tool: boolean, hint?: string): ConnectionTestResult =>
      ({
        ok: structured && tool,
        structured: structured ? { ok: true, mode: 'json_schema' } : { ok: false, error: '' },
        tool: tool ? { ok: true } : { ok: false, error: tool ? '' : 'The model did not call the tool.' },
        features: { dictation: structured, ask: structured && tool },
        hint,
      }) as unknown as ConnectionTestResult
    const cases: Array<ConnectionTestResult | string> = ['', '  ', 'The key was refused.', result(true, true), result(true, false), result(false, false), result(false, true, AI_MESSAGES.addressVersionHint)]
    for (const feature of features) {
      for (const c of cases) expect(featureProblemText(feature, c)).toBe(featureProblem(feature, c))
    }
  })

  it('the providers and the address help', () => {
    for (const preset of PROVIDER_PRESETS) expect(providerName(preset)).toBe(preset.name)
    expect(addressHelpText()).toBe(AI_MESSAGES.addressHelp)
  })

  it('the speech models', () => {
    for (const model of SPEECH.models) expect(speechModelLabel(model)).toBe(model.label)
    expect(SPEECH.models.some((model) => model.label.endsWith(' (higher precision)'))).toBe(true)
  })
})
