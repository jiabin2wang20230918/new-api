/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { STATUS_QUERY_KEY, type StatusData } from '@/lib/status-query'
import { Route as RegisterRoute } from '@/routes/(auth)/register'
import { Route as SignUpRoute } from '@/routes/(auth)/sign-up'
import { useAuthStore } from '@/stores/auth-store'

import {
  isPublicSignupOpen,
  isPublicSignupOpenForGuard,
} from '../public-signup'

let client: QueryClient

beforeEach(() => {
  localStorage.clear()
  useAuthStore.getState().auth.reset()
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  client.clear()
  localStorage.clear()
})

describe('isPublicSignupOpen', () => {
  it.each([
    {
      case: 'register_enabled is false',
      status: { register_enabled: false },
      open: false,
    },
    {
      case: 'self-use mode is on',
      status: { register_enabled: true, self_use_mode_enabled: true },
      open: false,
    },
    {
      case: 'register_enabled is true',
      status: { register_enabled: true },
      open: true,
    },
    { case: 'status has not loaded', status: undefined, open: true },
  ])('returns $open when $case', ({ status, open }) => {
    expect(isPublicSignupOpen(status)).toBe(open)
  })
})

describe('isPublicSignupOpenForGuard', () => {
  it('treats sign-up as closed when the status request fails', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new Error('network down'))

    await expect(isPublicSignupOpenForGuard(client)).resolves.toBe(false)
  })

  it('refetches a stale cached status instead of trusting an old open flag', async () => {
    client.setQueryData(STATUS_QUERY_KEY, { register_enabled: true })
    await client.invalidateQueries({ queryKey: STATUS_QUERY_KEY })
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: { register_enabled: false } },
    })

    await expect(isPublicSignupOpenForGuard(client)).resolves.toBe(false)
  })
})

// Mount the real sign-up and register guards on a minimal route tree so the
// test follows the redirects a visitor would get when opening those URLs.
async function landOn(path: string, status: StatusData) {
  client.setQueryData(STATUS_QUERY_KEY, status)
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()()
  const page = (routePath: string, beforeLoad?: unknown) =>
    createRoute({
      getParentRoute: () => root,
      path: routePath,
      // oxlint-disable-next-line typescript/no-explicit-any -- reuse the real guard
      beforeLoad: beforeLoad as any,
      component: () => null,
    })
  const router = createRouter({
    routeTree: root.addChildren([
      page('/sign-up', SignUpRoute.options.beforeLoad),
      page('/register', RegisterRoute.options.beforeLoad),
      page('/sign-in'),
      page('/dashboard'),
    ]),
    context: { queryClient: client },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  return router.state.location.pathname
}

describe('public sign-up routes', () => {
  it.each(['/sign-up', '/register'])(
    'redirects %s to sign in when registration is closed',
    async (path) => {
      await expect(landOn(path, { register_enabled: false })).resolves.toBe(
        '/sign-in'
      )
    }
  )

  it('keeps /sign-up reachable when registration is open', async () => {
    await expect(landOn('/sign-up', { register_enabled: true })).resolves.toBe(
      '/sign-up'
    )
  })

  it('forwards /register to /sign-up when registration is open', async () => {
    await expect(landOn('/register', { register_enabled: true })).resolves.toBe(
      '/sign-up'
    )
  })
})
