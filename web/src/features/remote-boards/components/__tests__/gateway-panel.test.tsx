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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import type { RemoteGatewayOnlineBoard } from '../../types'
import { RemoteBoardsDialogs } from '../remote-boards-dialogs'
import { RemoteBoardsProvider } from '../remote-boards-provider'
import { RemoteGatewayPanel } from '../remote-gateway-panel'

const rogue: RemoteGatewayOnlineBoard = {
  board_id: 'rogue-9',
  connected_at: 1_766_000_000,
  remote_addr: '203.0.113.9',
  active_sessions: 1,
}

function renderPanel(props: React.ComponentProps<typeof RemoteGatewayPanel>) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RemoteBoardsProvider>
        <RemoteGatewayPanel {...props} />
        <RemoteBoardsDialogs />
      </RemoteBoardsProvider>
    </QueryClientProvider>
  )
}

describe('RemoteGatewayPanel', () => {
  it('renders nothing when the gateway is ok and every connected board is registered', () => {
    renderPanel({ gatewayStatus: 'ok', unregisteredBoards: [] })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the unavailable notice when the gateway is unreachable', () => {
    renderPanel({ gatewayStatus: 'unreachable', unregisteredBoards: [] })
    expect(
      screen.getByText('Live connection status is unavailable')
    ).toBeInTheDocument()
  })

  it('opens the register drawer prefilled with the unregistered board ID when Register is clicked', async () => {
    const user = userEvent.setup()
    renderPanel({ gatewayStatus: 'ok', unregisteredBoards: [rogue] })
    expect(screen.getByText('203.0.113.9')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Register' }))

    expect(await screen.findByDisplayValue('rogue-9')).toBeInTheDocument()
    expect(screen.getByText('Register remote board')).toBeInTheDocument()
  })
})
