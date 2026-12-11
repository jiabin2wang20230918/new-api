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
import type { TFunction } from 'i18next'
import { z } from 'zod'

import { REMOTE_BOARD_STATUS, REMOTE_BOARD_VALIDATION } from '../constants'
import type { RemoteBoard } from '../types'

export function getRemoteBoardFormSchema(t: TFunction) {
  return z.object({
    board_id: z
      .string()
      .trim()
      .min(1, t('Board ID is required'))
      .max(
        REMOTE_BOARD_VALIDATION.BOARD_ID_MAX_LENGTH,
        t('Board ID must be at most {{max}} characters', {
          max: REMOTE_BOARD_VALIDATION.BOARD_ID_MAX_LENGTH,
        })
      )
      .regex(
        REMOTE_BOARD_VALIDATION.BOARD_ID_PATTERN,
        t(
          'Board ID may only contain letters, digits, dot, underscore and hyphen'
        )
      ),
    name: z
      .string()
      .trim()
      .min(1, t('Name is required'))
      .max(
        REMOTE_BOARD_VALIDATION.NAME_MAX_LENGTH,
        t('Name must be at most {{max}} characters', {
          max: REMOTE_BOARD_VALIDATION.NAME_MAX_LENGTH,
        })
      ),
    remark: z.string(),
    device_public_key: z.string(),
    enabled: z.boolean(),
  })
}

export type RemoteBoardFormValues = z.infer<
  ReturnType<typeof getRemoteBoardFormSchema>
>

export const REMOTE_BOARD_FORM_DEFAULT_VALUES: RemoteBoardFormValues = {
  board_id: '',
  name: '',
  remark: '',
  device_public_key: '',
  enabled: true,
}

export function remoteBoardToFormValues(
  board: RemoteBoard
): RemoteBoardFormValues {
  return {
    board_id: board.board_id,
    name: board.name,
    remark: board.remark,
    device_public_key: board.device_public_key,
    enabled: board.status === REMOTE_BOARD_STATUS.ACTIVE,
  }
}
