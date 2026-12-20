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
import { CircleAlert, Plus, Unplug } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatTimestampRelative, formatTimestampToDate } from '@/lib/format'

import { REMOTE_GATEWAY_STATUS } from '../constants'
import type { RemoteGatewayOnlineBoard, RemoteGatewayStatus } from '../types'
import { useRemoteBoards } from './remote-boards-provider'

type RemoteGatewayPanelProps = {
  gatewayStatus?: RemoteGatewayStatus
  unregisteredBoards: RemoteGatewayOnlineBoard[]
}

// Notices above the board table: live status unavailable, and boards that
// are connected to the gateway but not registered in TokenLink.
export function RemoteGatewayPanel(props: RemoteGatewayPanelProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { setOpen, setCurrentRow, setCreateBoardId } = useRemoteBoards()

  const unavailable =
    props.gatewayStatus !== undefined &&
    props.gatewayStatus !== REMOTE_GATEWAY_STATUS.OK
  if (!unavailable && props.unregisteredBoards.length === 0) return null

  return (
    <div className='flex flex-col gap-3'>
      {unavailable && (
        <Alert>
          <Unplug aria-hidden='true' />
          <AlertTitle>{t('Live connection status is unavailable')}</AlertTitle>
          <AlertDescription>
            {props.gatewayStatus === REMOTE_GATEWAY_STATUS.UNCONFIGURED
              ? t(
                  'The remote gateway internal API is not configured (REMOTE_GATEWAY_INTERNAL_URL / REMOTE_GATEWAY_INTERNAL_SECRET).'
                )
              : t(
                  'The remote gateway could not be reached. Board connection status is shown as unknown.'
                )}
          </AlertDescription>
        </Alert>
      )}
      {props.unregisteredBoards.length > 0 && (
        <Alert>
          <CircleAlert aria-hidden='true' />
          <AlertTitle>
            {t('Connected boards not registered in TokenLink: {{count}}', {
              count: props.unregisteredBoards.length,
            })}
          </AlertTitle>
          <AlertDescription>
            <p>
              {t(
                'These boards are connected to the remote gateway but cannot be assigned to users until they are registered.'
              )}
            </p>
            <ul className='mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto'>
              {props.unregisteredBoards.map((board) => (
                <li
                  key={board.board_id}
                  className='text-foreground flex flex-wrap items-center gap-x-3 gap-y-1'
                >
                  <span className='font-mono text-sm font-medium'>
                    {board.board_id}
                  </span>
                  <span className='text-muted-foreground font-mono text-xs'>
                    {board.remote_addr || '-'}
                  </span>
                  {board.connected_at > 0 && (
                    <time
                      dateTime={new Date(
                        board.connected_at * 1000
                      ).toISOString()}
                      title={formatTimestampToDate(board.connected_at)}
                      className='text-muted-foreground text-xs'
                    >
                      {t('Connected {{time}}', {
                        time: formatTimestampRelative(
                          board.connected_at,
                          'seconds',
                          locale
                        ),
                      })}
                    </time>
                  )}
                  <Button
                    size='sm'
                    variant='outline'
                    className='ml-auto h-7'
                    onClick={() => {
                      setCurrentRow(null)
                      setCreateBoardId(board.board_id)
                      setOpen('create')
                    }}
                  >
                    <Plus className='h-3.5 w-3.5' aria-hidden='true' />
                    {t('Register')}
                  </Button>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}
