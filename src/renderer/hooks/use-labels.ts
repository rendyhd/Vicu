import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useLabelOrder } from './use-label-order'
import { sortLabels } from '../../shared/label-order'

export function useLabels() {
  const { order, manualIds } = useLabelOrder()
  const query = useQuery({
    queryKey: ['labels'],
    queryFn: async () => {
      const result = await api.fetchLabels()
      if (!result.success) throw new Error(result.error)
      return result.data
    },
  })
  const data = useMemo(
    () => (query.data ? sortLabels(query.data, order, manualIds) : query.data),
    [query.data, order, manualIds],
  )
  return { ...query, data }
}
