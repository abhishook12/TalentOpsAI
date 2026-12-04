import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import api from '../../services/api'
import { usePrefetchRecruiters, useRecruiters } from './useRecruiters'

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }))

it('reuses a filtered prefetched page and aborts an abandoned search', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const filters = { company: 'Example', has_phone: 'yes' }
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  api.get.mockResolvedValue({ data: { results: [] } })
  const { result, rerender, unmount } = renderHook(({ page, search }) => ({
    list: useRecruiters(page, search, filters),
    next: usePrefetchRecruiters(page, search, filters),
  }), { wrapper, initialProps: { page: 1, search: 'analyst' } })
  await waitFor(() => expect(result.current.list.isSuccess).toBe(true))
  await act(() => result.current.next())
  rerender({ page: 2, search: 'analyst' })
  expect(result.current.list.isSuccess).toBe(true)
  expect(api.get).toHaveBeenCalledTimes(2)
  expect(api.get.mock.calls[1][0]).toContain('page=2&limit=50&search=analyst&company=Example&has_phone=true')
  api.get.mockImplementationOnce(() => new Promise(() => {}))
  rerender({ page: 1, search: 'engineer' })
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(3))
  const { signal } = api.get.mock.calls[2][1]
  unmount()
  expect(signal.aborted).toBe(true)
  client.clear()
})
