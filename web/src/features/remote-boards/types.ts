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
  // Live gateway state. online is null when the gateway could not be asked;
  // the other live fields are absent on create/update responses.
  online?: boolean | null
  connected_at?: number // unix seconds, 0 when unknown or offline
  remote_addr?: string
  active_sessions?: number
  // Summary of the assignee's remote terminal tokens; null when unassigned.
  terminal_token?: RemoteTerminalTokenSummary | null
}

export type RemoteTerminalTokenState = 'none' | 'active' | 'expired'

// A remote terminal token is an access token whose only scope is
// remote:connect. expires_at is the latest expiry of the active tokens,
// 0 when one of them never expires.
export type RemoteTerminalTokenSummary = {
  status: RemoteTerminalTokenState
  active_count: number
  expires_at: number
}

// A terminal token without its secret; only the last four characters remain.
export type RemoteTerminalToken = {
  id: number
  name: string
  token_hint: string
  expires_at: number
  expired: boolean
  created_at: number
  last_used_at: number
  last_used_ip: string
}

export type RemoteTerminalTokenStatus = {
  user_id: number
  username: string
  user_status: number
  board_id: string
  summary: RemoteTerminalTokenSummary
  tokens: RemoteTerminalToken[]
  // Tokens granting remote:connect along with other scopes; counted only.
  other_connect_tokens: number
}

export type RemoteTerminalTokenIssued = {
  token: string
  item: RemoteTerminalToken
}

// An assignee candidate; board_id is empty when the user has no board.
export type RemoteBoardUser = {
  id: number
  username: string
  display_name: string
  role: number
  status: number
  board_id: string
}

export type RemoteGatewayStatus = 'ok' | 'unconfigured' | 'unreachable'

// A board the gateway reports as connected but that is not registered.
export type RemoteGatewayOnlineBoard = {
  board_id: string
  connected_at: number // unix seconds, 0 when unknown
  remote_addr: string
  active_sessions: number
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

export interface RemoteBoardsPageData extends PageData<RemoteBoard> {
  gateway_status?: RemoteGatewayStatus
  unregistered_online_boards?: RemoteGatewayOnlineBoard[]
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
  | 'terminal-token'
