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
import { api } from '@/lib/api'

import type {
  ApiResponse,
  GetRemoteBoardsParams,
  RemoteBoard,
  RemoteBoardAssignment,
  RemoteBoardCreatePayload,
  RemoteBoardsPageData,
  RemoteBoardUpdatePayload,
  RemoteTicketKeyInfo,
} from './types'

const BASE = '/api/remote/admin'

export async function getRemoteBoards(
  params: GetRemoteBoardsParams = {}
): Promise<ApiResponse<RemoteBoardsPageData>> {
  const query = new URLSearchParams()
  query.set('p', String(params.p ?? 1))
  query.set('page_size', String(params.page_size ?? 20))
  if (params.keyword) query.set('keyword', params.keyword)
  const res = await api.get(`${BASE}/boards?${query.toString()}`)
  return res.data
}

export async function createRemoteBoard(
  data: RemoteBoardCreatePayload
): Promise<ApiResponse<RemoteBoard>> {
  const res = await api.post(`${BASE}/boards`, data)
  return res.data
}

export async function updateRemoteBoard(
  boardId: string,
  data: RemoteBoardUpdatePayload
): Promise<ApiResponse<RemoteBoard>> {
  const res = await api.put(
    `${BASE}/boards/${encodeURIComponent(boardId)}`,
    data
  )
  return res.data
}

export async function assignRemoteBoard(
  userId: number,
  boardId: string
): Promise<ApiResponse<RemoteBoardAssignment>> {
  const res = await api.post(`${BASE}/assignments`, {
    user_id: userId,
    board_id: boardId,
  })
  return res.data
}

export async function unassignRemoteBoardUser(
  userId: number
): Promise<ApiResponse> {
  const res = await api.delete(`${BASE}/assignments/${userId}`)
  return res.data
}

export async function getRemoteTicketKey(): Promise<
  ApiResponse<RemoteTicketKeyInfo>
> {
  const res = await api.get(`${BASE}/ticket-key`)
  return res.data
}
