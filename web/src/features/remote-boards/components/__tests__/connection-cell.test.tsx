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
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { RemoteBoard, RemoteGatewayStatus } from '../../types'
import { RemoteBoardConnectionCell } from '../remote-board-connection-cell'

const board: RemoteBoard = {
  id: 1,
  board_id: 'board-01',
  name: 'Board 01',
  status: 1,
  remark: '',
  device_public_key: '',
  created_time: 0,
  updated_time: 0,
  assigned_user_id: 0,
  assigned_username: '',
  assigned_time: 0,
}

function renderCell(live: Partial<RemoteBoard>, status?: RemoteGatewayStatus) {
  render(
    <RemoteBoardConnectionCell
      board={{ ...board, ...live }}
      gatewayStatus={status}
    />
  )
}

describe('RemoteBoardConnectionCell', () => {
  it('shows Online with the active session count when the gateway reports the board connected', () => {
    renderCell(
      { online: true, active_sessions: 2, connected_at: 1_766_000_000 },
      'ok'
    )
    expect(screen.getByText('Online')).toBeInTheDocument()
    expect(screen.getByText('Sessions: 2')).toBeInTheDocument()
  })

  it('shows Offline when the gateway answered and the board is not connected', () => {
    renderCell({ online: false }, 'ok')
    expect(screen.getByText('Offline')).toBeInTheDocument()
  })

  it.each(['unconfigured', 'unreachable'] as const)(
    'shows Unknown instead of Offline when the gateway is %s',
    (status) => {
      renderCell({ online: null }, status)
      expect(screen.getByText('Unknown')).toBeInTheDocument()
      expect(screen.queryByText('Offline')).not.toBeInTheDocument()
    }
  )
})
