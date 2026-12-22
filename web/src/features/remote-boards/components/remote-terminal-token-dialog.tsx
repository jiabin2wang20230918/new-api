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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { AccessTokenDialog } from '@/features/security/components/dialogs/access-token-dialog'
import { resolveAccessTokenExpiry } from '@/features/security/lib/access-token-schema'
import { formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { AuthOperationError } from '@/lib/secure-verification'
import { createServerError } from '@/lib/server-error-message'

import {
  getRemoteTerminalTokens,
  issueRemoteTerminalToken,
  revokeRemoteTerminalTokens,
} from '../api'
import {
  REMOTE_BOARDS_QUERY_KEY,
  REMOTE_TERMINAL_TOKEN_EXPIRY_OPTIONS,
  REMOTE_TERMINAL_TOKEN_QUERY_KEY,
  REMOTE_TERMINAL_TOKEN_STATES,
  type RemoteTerminalTokenExpiry,
} from '../constants'
import type { RemoteBoard } from '../types'
import { useRemoteBoards } from './remote-boards-provider'
import { RemoteTerminalTokenList } from './remote-terminal-token-list'

const USER_STATUS_ENABLED = 1

type RemoteTerminalTokenDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  board: RemoteBoard | null
}

// Manages the assignee's remote terminal tokens: access tokens whose only
// permission is remote:connect, used by the desktop terminal client.
export function RemoteTerminalTokenDialog(
  props: RemoteTerminalTokenDialogProps
) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { requestVerification, verificationActive } = useRemoteBoards()
  const userId = props.board?.assigned_user_id ?? 0
  const username = props.board?.assigned_username ?? ''
  const [expiry, setExpiry] = useState<RemoteTerminalTokenExpiry>('90d')
  const [issuedToken, setIssuedToken] = useState<string | null>(null)
  const [confirmRevoke, setConfirmRevoke] = useState(false)

  useEffect(() => {
    if (props.open) return
    setIssuedToken(null)
    setConfirmRevoke(false)
    setExpiry('90d')
  }, [props.open])

  const statusQuery = useQuery({
    queryKey: [...REMOTE_TERMINAL_TOKEN_QUERY_KEY, userId],
    queryFn: async () => {
      const result = await getRemoteTerminalTokens(userId)
      if (!result.success || !result.data) {
        throw createServerError(result, t('Failed to load terminal tokens'))
      }
      return result.data
    },
    enabled: props.open && userId > 0,
  })
  const status = statusQuery.data

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: [...REMOTE_TERMINAL_TOKEN_QUERY_KEY, userId],
      }),
      queryClient.invalidateQueries({ queryKey: REMOTE_BOARDS_QUERY_KEY }),
    ])
  }

  const issueMutation = useMutation({
    mutationFn: async () => {
      const proof = await requestVerification({
        scope: 'admin.user.remote_token.issue',
        context: { user_id: userId },
        title: t('Verify to issue a terminal token'),
        description: t(
          'Confirm your identity before changing the account {{username}}.',
          { username }
        ),
      })
      if (!proof) return null
      const result = await issueRemoteTerminalToken(
        userId,
        { expires_at: resolveAccessTokenExpiry({ expiry }, Date.now()) },
        proof.proof_token
      )
      if (!result.success || !result.data) {
        throw createServerError(result, t('Failed to issue terminal token'))
      }
      return result.data.token
    },
    onSuccess: async (token) => {
      if (!token) return
      setIssuedToken(token)
      toast.success(t('Terminal token issued'))
      await refresh()
    },
    onError: (error) => {
      handleServerError(
        AuthOperationError.from(error),
        t('Failed to issue terminal token')
      )
    },
  })

  const revokeMutation = useMutation({
    mutationFn: async () => {
      const result = await revokeRemoteTerminalTokens(userId)
      if (!result.success) {
        throw createServerError(result, t('Failed to revoke terminal tokens'))
      }
      return result.data?.revoked ?? 0
    },
    onSuccess: async (revoked) => {
      toast.success(t('Revoked {{count}} terminal tokens', { count: revoked }))
      setConfirmRevoke(false)
      await refresh()
    },
  })

  if (issuedToken) {
    return (
      <AccessTokenDialog
        token={issuedToken}
        onClose={() => setIssuedToken(null)}
      />
    )
  }

  const state = status
    ? REMOTE_TERMINAL_TOKEN_STATES[status.summary.status]
    : undefined
  const userEnabled = status?.user_status === USER_STATUS_ENABLED
  const hasTokens = (status?.tokens.length ?? 0) > 0

  return (
    <>
      <Dialog
        open={props.open && !verificationActive && !confirmRevoke}
        onOpenChange={props.onOpenChange}
        title={t('Terminal token')}
        description={t(
          'Issue or revoke the access token {{user}} uses to connect the desktop terminal to board {{board}}. It can only open remote sessions.',
          { user: username, board: props.board?.board_id ?? '' }
        )}
        contentClassName='sm:max-w-lg'
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              className='text-destructive'
              disabled={!hasTokens || revokeMutation.isPending}
              onClick={() => setConfirmRevoke(true)}
            >
              {t('Revoke terminal tokens')}
            </Button>
            <Button
              type='button'
              disabled={!userEnabled || issueMutation.isPending}
              onClick={() => issueMutation.mutate()}
            >
              {issueMutation.isPending && <Spinner data-icon='inline-start' />}
              {t('Generate token')}
            </Button>
          </>
        }
      >
        {statusQuery.isError && (
          <p role='alert' className='text-destructive py-6 text-center text-sm'>
            {t('Failed to load terminal tokens')}
          </p>
        )}
        {!statusQuery.isError && (!status || !state) && (
          <div className='flex justify-center py-6'>
            <Spinner />
          </div>
        )}
        {status && state && (
          <div className='space-y-4'>
            <div className='flex flex-wrap items-center gap-2 text-sm'>
              <span className='text-muted-foreground'>{t('Status')}</span>
              <StatusBadge
                label={t(state.labelKey)}
                variant={state.variant}
                copyable={false}
              />
              {status.summary.status === 'active' && (
                <span className='text-muted-foreground text-xs'>
                  {status.summary.expires_at > 0
                    ? t('Valid until {{time}}', {
                        time: formatTimestampToDate(status.summary.expires_at),
                      })
                    : t('Never expires')}
                </span>
              )}
            </div>
            {!userEnabled && (
              <p role='alert' className='text-warning text-sm'>
                {t(
                  'This user is disabled and cannot connect. Enable the account before issuing a token.'
                )}
              </p>
            )}
            <RemoteTerminalTokenList tokens={status.tokens} />
            {status.other_connect_tokens > 0 && (
              <p className='text-muted-foreground text-xs'>
                {t(
                  'The user also has {{count}} other access tokens that include remote connection. They are managed by the user and are not changed here.',
                  { count: status.other_connect_tokens }
                )}
              </p>
            )}
            <div className='space-y-2'>
              <Label id='remote-terminal-token-expiry'>{t('Expiration')}</Label>
              <ToggleGroup
                value={[expiry]}
                onValueChange={(values) => {
                  const next = values.find((value) => value !== expiry)
                  if (next) setExpiry(next as RemoteTerminalTokenExpiry)
                }}
                aria-labelledby='remote-terminal-token-expiry'
                variant='outline'
                spacing={2}
                className='grid w-full grid-cols-3 gap-2 sm:grid-cols-5'
              >
                {REMOTE_TERMINAL_TOKEN_EXPIRY_OPTIONS.map((option) => (
                  <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className='w-full'
                  >
                    {t(option.labelKey)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'The new token is shown once. Hand it to the customer to sign in to the desktop terminal.'
                )}
              </p>
            </div>
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        destructive
        open={props.open && confirmRevoke}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirmRevoke(false)
        }}
        isLoading={revokeMutation.isPending}
        className='max-w-md'
        title={t('Revoke terminal tokens?')}
        desc={t(
          'All remote terminal tokens of {{user}} will be deleted. The desktop terminal can no longer open sessions with them, and files uploaded with them are removed from the board.',
          { user: username }
        )}
        confirmText={t('Revoke')}
        handleConfirm={() => revokeMutation.mutate()}
      />
    </>
  )
}
