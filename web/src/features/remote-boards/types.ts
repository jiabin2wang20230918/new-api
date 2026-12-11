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
// ============================================================================
// Remote Board Types
// ============================================================================

export type RemoteBoard = {
  id: number
  board_id: string
  name: string
  status: number // 1: active, 2: disabled
  remark: string
  device_public_key: string
  created_time: number
  updated_time: number
  assigned_user_id: number // 0 when unassigned
  assigned_username: string
  assigned_time: number
}

export type RemoteBoardAssignment = {
  id: number
  user_id: number
  username: string
  board_id: string
  assigned_by: number
  created_time: number
}

export type RemoteTicketKeyInfo = {
  configured: boolean
  public_key: string
  issuer: string
  audience: string
  gateway_url: string
  ttl_seconds: number
}

// ============================================================================
// API Request/Response Types
// ============================================================================

export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
}

export interface PageData<T> {
  page: number
  page_size: number
  total: number
  items: T[]
}

export interface GetRemoteBoardsParams {
  p?: number
  page_size?: number
  keyword?: string
}

export interface RemoteBoardUpdatePayload {
  name: string
  remark: string
  device_public_key: string
  status: number
}

export interface RemoteBoardCreatePayload extends RemoteBoardUpdatePayload {
  board_id: string
}

// ============================================================================
// Dialog Types
// ============================================================================

export type RemoteBoardsDialogType =
  | 'create'
  | 'update'
  | 'assign'
  | 'unassign'
  | 'toggle-status'
