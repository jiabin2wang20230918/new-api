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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { RemoteBoards } from '..'
import type { RemoteBoard, RemoteBoardsPageData } from '../types'

function board(boardId: string, online: boolean | null): RemoteBoard {
  return {
    id: 1,
    board_id: boardId,
    name: `${boardId}-name`,
    status: 1,
    remark: '',
    device_public_key: '',
    created_time: 0,
    updated_time: 0,
    assigned_user_id: 0,
    assigned_username: '',
    assigned_time: 0,
    online,
    connected_at: online ? 1_766_000_000 : 0,
    remote_addr: online ? '10.0.0.1' : '',
    active_sessions: online ? 2 : 0,
  }
}

function boardsPage(
  overrides: Partial<RemoteBoardsPageData>
): RemoteBoardsPageData {
  return {
    page: 1,
    page_size: 20,
    total: 0,
    items: [],
    gateway_status: 'ok',
    unregistered_online_boards: [],
    ...overrides,
  }
}

// Mocks only the HTTP boundary; `boards` undefined keeps the list pending.
function mockApi(boards: RemoteBoardsPageData | undefined) {
  vi.spyOn(api, 'get').mockImplementation((url: string) => {
    if (url.startsWith('/api/remote/admin/boards')) {
      if (!boards) return new Promise(() => {})
      return Promise.resolve({ data: { success: true, data: boards } })
    }
    if (url === '/api/remote/admin/ticket-key') {
      return Promise.resolve({
        data: {
          success: true,
          data: {
            configured: true,
            public_key: 'pk',
            issuer: 'tokenlink',
            audience: 'remote',
            gateway_url: 'wss://gw.example',
            ttl_seconds: 60,
          },
        },
      })
    }
    return Promise.resolve({ data: { success: true, data: {} } })
  })
}

const clients: QueryClient[] = []

async function renderPage() {
  const root = createRootRoute()
  const auth = createRoute({ getParentRoute: () => root, id: '_authenticated' })
  const page = createRoute({
    getParentRoute: () => auth,
    path: 'remote-boards/',
    component: RemoteBoards,
  })
  const router = createRouter({
    routeTree: root.addChildren([auth.addChildren([page])]),
    history: createMemoryHistory({ initialEntries: ['/remote-boards/'] }),
  })
  await router.load()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  clients.push(client)
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  clients.splice(0).forEach((client) => client.clear())
})

describe('RemoteBoards page', () => {
  it('renders the toolbar while the board list is still loading', async () => {
    mockApi(undefined)
    await renderPage()

    expect(
      await screen.findByPlaceholderText('Filter by board ID or name...')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Register board' })
    ).toBeInTheDocument()
  })

  it('shows online and offline boards with unregistered connected boards once loaded', async () => {
    mockApi(
      boardsPage({
        total: 2,
        items: [board('board-on', true), board('board-off', false)],
        unregistered_online_boards: [
          {
            board_id: 'rogue-9',
            connected_at: 1_766_000_000,
            remote_addr: '203.0.113.9',
            active_sessions: 1,
          },
        ],
      })
    )
    await renderPage()

    expect((await screen.findAllByText('board-on')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('board-off').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Online').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Offline').length).toBeGreaterThan(0)
    expect(screen.getByText('rogue-9')).toBeInTheDocument()
  })

  it.each([
    [
      'unreachable',
      'The remote gateway could not be reached. Board connection status is shown as unknown.',
    ],
    [
      'unconfigured',
      'The remote gateway internal API is not configured (REMOTE_GATEWAY_INTERNAL_URL / REMOTE_GATEWAY_INTERNAL_SECRET).',
    ],
  ] as const)(
    'shows boards with unknown status when the gateway is %s',
    async (gatewayStatus, notice) => {
      mockApi(
        boardsPage({
          total: 1,
          items: [board('board-x', null)],
          gateway_status: gatewayStatus,
        })
      )
      await renderPage()

      expect((await screen.findAllByText('board-x')).length).toBeGreaterThan(0)
      expect(screen.getByText(notice)).toBeInTheDocument()
      expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    }
  )
})
