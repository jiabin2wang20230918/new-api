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
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import type { RemoteBoard, RemoteTerminalTokenStatus } from '../../types'
import { RemoteBoardsDialogs } from '../remote-boards-dialogs'
import {
  RemoteBoardsProvider,
  useRemoteBoards,
} from '../remote-boards-provider'

const board: RemoteBoard = {
  id: 1,
  board_id: 'board-vip',
  name: 'VIP',
  status: 1,
  remark: '',
  device_public_key: '',
  created_time: 0,
  updated_time: 0,
  assigned_user_id: 7,
  assigned_username: 'vip-customer',
  assigned_time: 0,
}

function tokenStatus(
  overrides: Partial<RemoteTerminalTokenStatus> = {}
): RemoteTerminalTokenStatus {
  return {
    user_id: 7,
    username: 'vip-customer',
    user_status: 1,
    board_id: 'board-vip',
    summary: { status: 'none', active_count: 0, expires_at: 0 },
    tokens: [],
    other_connect_tokens: 0,
    ...overrides,
  }
}

function OpenTerminalTokenDialog() {
  const { setOpen, setCurrentRow } = useRemoteBoards()
  useEffect(() => {
    setCurrentRow(board)
    setOpen('terminal-token')
  }, [setOpen, setCurrentRow])
  return null
}

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <RemoteBoardsProvider>
        <OpenTerminalTokenDialog />
        <RemoteBoardsDialogs />
      </RemoteBoardsProvider>
    </QueryClientProvider>
  )
}

function mockStatus(status: RemoteTerminalTokenStatus) {
  vi.spyOn(api, 'get').mockImplementation((url: string) => {
    if (url === '/api/remote/admin/terminal-tokens/7') {
      return Promise.resolve({ data: { success: true, data: status } })
    }
    if (url === '/api/verify/methods') {
      return Promise.resolve({
        data: {
          success: true,
          data: {
            scope: 'admin.user.remote_token.issue',
            methods: [{ method: 'password', available: true }],
            oauth_providers: [],
            password_encryption_enabled: false,
          },
        },
      })
    }
    return Promise.resolve({ data: { success: true, data: {} } })
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('RemoteTerminalTokenDialog', () => {
  it('issues a token only after step-up verification and shows the raw token once', async () => {
    mockStatus(tokenStatus())
    const raw = `nap_${'a'.repeat(43)}`
    const post = vi.spyOn(api, 'post').mockImplementation((url: string) => {
      if (url === '/api/verify') {
        return Promise.resolve({
          data: {
            success: true,
            data: {
              proof_token: 'proof-1',
              method: 'password',
              scope: 'admin.user.remote_token.issue',
              expires_at: Math.floor(Date.now() / 1000) + 300,
            },
          },
        })
      }
      return Promise.resolve({
        data: { success: true, data: { token: raw, item: { id: 9 } } },
      })
    })
    const user = userEvent.setup()
    renderDialog()

    expect(await screen.findByText('No token')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Generate token' }))
    await user.type(
      await screen.findByLabelText('Password', { selector: 'input' }),
      'admin-password'
    )
    await user.click(screen.getByRole('button', { name: 'Verify' }))

    expect(await screen.findByDisplayValue(raw)).toBeInTheDocument()
    expect(post).toHaveBeenCalledWith(
      '/api/remote/admin/terminal-tokens/7',
      { expires_at: expect.any(Number) },
      expect.objectContaining({
        headers: { 'X-Security-Proof': 'proof-1' },
        singleUseAuthorization: true,
      })
    )

    // The header close icon and the footer button both close it.
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0])
    await waitFor(() =>
      expect(screen.queryByDisplayValue(raw)).not.toBeInTheDocument()
    )
  })

  it('does not issue a token when verification is cancelled', async () => {
    mockStatus(tokenStatus())
    const post = vi.spyOn(api, 'post')
    const user = userEvent.setup()
    renderDialog()

    await user.click(
      await screen.findByRole('button', { name: 'Generate token' })
    )
    await screen.findByLabelText('Password', { selector: 'input' })
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(
      await screen.findByRole('button', { name: 'Generate token' })
    ).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('revokes the terminal tokens after confirmation', async () => {
    mockStatus(
      tokenStatus({
        summary: { status: 'active', active_count: 1, expires_at: 0 },
        tokens: [
          {
            id: 9,
            name: 'Remote terminal',
            token_hint: 'wxyz',
            expires_at: 0,
            expired: false,
            created_at: 1_766_000_000,
            last_used_at: 0,
            last_used_ip: '',
          },
        ],
        other_connect_tokens: 2,
      })
    )
    const remove = vi
      .spyOn(api, 'delete')
      .mockResolvedValue({ data: { success: true, data: { revoked: 1 } } })
    const user = userEvent.setup()
    renderDialog()

    expect(await screen.findByText('Valid')).toBeInTheDocument()
    expect(screen.getByText('nap_…wxyz')).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Revoke terminal tokens' })
    )
    await user.click(await screen.findByRole('button', { name: 'Revoke' }))

    await waitFor(() =>
      expect(remove).toHaveBeenCalledWith('/api/remote/admin/terminal-tokens/7')
    )
  })

  it('shows an error instead of loading forever when the status request fails', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: false, message: 'User not found' },
    })
    renderDialog()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Failed to load terminal tokens'
    )
    expect(
      screen.getByRole('button', { name: 'Generate token' })
    ).toBeDisabled()
  })

  it('disables issuing and revoking when the user is disabled and has no token', async () => {
    mockStatus(tokenStatus({ user_status: 2 }))
    renderDialog()

    expect(
      await screen.findByRole('button', { name: 'Generate token' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Revoke terminal tokens' })
    ).toBeDisabled()
  })
})
