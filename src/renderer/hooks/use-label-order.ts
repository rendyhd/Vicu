import { useMemo } from 'react'
import { useSetSyncedPreference, useSyncedPrefs } from './use-synced-prefs'
import {
  LABEL_ORDER_KEY,
  LABEL_ORDER_MANUAL_KEY,
  canReorderLabels,
  labelOrderValueToWrite,
  manualLabelOrderToWrite,
  parseLabelOrder,
  readManualLabelOrder,
  type LabelOrderKey,
} from '../../shared/label-order'

/**
 * Label order (cross-app semantics section 26), synced across devices through `vicu-prefs:v1`:
 * `label_order` for the sort mode (`title` default, written as `null`) and `label_order.manual`
 * for the custom id sequence in manual mode.
 */
export function useLabelOrder() {
  const { snapshot } = useSyncedPrefs()
  const set = useSetSyncedPreference()
  const order = parseLabelOrder(snapshot.values[LABEL_ORDER_KEY])
  const rawManual = snapshot.values[LABEL_ORDER_MANUAL_KEY]
  const manualIds = useMemo(() => readManualLabelOrder(rawManual), [rawManual])
  return {
    order,
    manualIds,
    canReorder: canReorderLabels(order),
    setOrder: (next: LabelOrderKey) => set.mutate({ key: LABEL_ORDER_KEY, value: labelOrderValueToWrite(next) }),
    setManualOrder: (ids: readonly number[]) => set.mutate({ key: LABEL_ORDER_MANUAL_KEY, value: manualLabelOrderToWrite(ids) }),
  }
}
