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
import type { QueryClient } from '@tanstack/react-query'

import { statusQueryOptions } from '@/lib/status-query'

interface PublicSignupStatus {
  self_use_mode_enabled?: unknown
  register_enabled?: unknown
}

/**
 * Whether the site offers public self-service sign-up.
 *
 * Sign-up is closed in self-use mode or when the admin turns off
 * `register_enabled`. A status that has not loaded yet counts as open, the
 * same way the sign-in page has always treated it; the backend still rejects
 * registrations while the switch is off.
 */
export function isPublicSignupOpen(
  status: PublicSignupStatus | null | undefined
): boolean {
  if (status?.self_use_mode_enabled) return false
  return status?.register_enabled !== false
}

/**
 * Resolve {@link isPublicSignupOpen} for a router `beforeLoad` guard.
 *
 * Awaits the shared `['status']` query so a stale cache entry cannot keep the
 * sign-up form reachable. Fails closed: when status cannot be read, the guard
 * treats sign-up as closed and sends the visitor to sign in instead.
 */
export async function isPublicSignupOpenForGuard(
  queryClient: QueryClient
): Promise<boolean> {
  try {
    const status = await queryClient.fetchQuery(statusQueryOptions)
    return isPublicSignupOpen(status)
  } catch {
    return false
  }
}
