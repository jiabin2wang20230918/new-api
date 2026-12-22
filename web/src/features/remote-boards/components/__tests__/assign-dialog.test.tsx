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
import { afterEach, describe, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import type { RemoteBoard, RemoteBoardUser } from '../../types'
import { RemoteBoardAssignDialog } from '../remote-board-assign-dialog'

const board = { board_id: 'board-vip' } as RemoteBoard

const users: RemoteBoardUser[] = [
  {
    id: 7,
    username: 'vip-customer',
    display_name: 'VIP Customer',
    role: 1,
    status: 1,
    board_id: '',
  },
  {
    id: 8,
    username: 'vip-other',
    display_name: '',
    role: 1,
    status: 1,
    board_id: 'board-02',
  },
]

function renderAssignDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <RemoteBoardAssignDialog open onOpenChange={() => {}} board={board} />
    </QueryClientProvider>
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('RemoteBoardAssignDialog', () => {
  it('assigns the user picked from a username search by user ID', async () => {
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValue({ data: { success: true, data: users } })
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ data: { success: true, data: {} } })
    const user = userEvent.setup()
    renderAssignDialog()

    await user.type(screen.getByLabelText('User'), 'vip')
    const pick = await screen.findByRole('radio', { name: /vip-customer/ })
    expect(get).toHaveBeenCalledWith('/api/remote/admin/users?keyword=vip')
    await user.click(pick)
    await user.click(screen.getByRole('button', { name: 'Assign' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/remote/admin/assignments', {
        user_id: 7,
        board_id: 'board-vip',
      })
    )
  })

  it('does not let a user who already has a board be picked', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: users },
    })
    const user = userEvent.setup()
    renderAssignDialog()

    await user.type(screen.getByLabelText('User'), 'vip')

    const taken = await screen.findByRole('radio', { name: /vip-other/ })
    expect(taken).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Already assigned to board-02')).toBeInTheDocument()
  })

  it('asks for a user when submitting without a selection', async () => {
    const post = vi.spyOn(api, 'post')
    const user = userEvent.setup()
    renderAssignDialog()

    await user.click(screen.getByRole('button', { name: 'Assign' }))

    expect(await screen.findByText('Select a user')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })
})
