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
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from 'zod'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { createServerError } from '@/lib/server-error-message'

import { assignRemoteBoard } from '../api'
import { REMOTE_BOARDS_QUERY_KEY } from '../constants'
import type { RemoteBoard } from '../types'

type RemoteBoardAssignDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  board: RemoteBoard | null
}

type AssignFormValues = { user_id: string }

export function RemoteBoardAssignDialog(props: RemoteBoardAssignDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const schema = useMemo(
    () =>
      z.object({
        user_id: z
          .string()
          .trim()
          .regex(/^[1-9]\d*$/, t('Enter a valid user ID')),
      }),
    [t]
  )
  const form = useForm<AssignFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { user_id: '' },
  })

  useEffect(() => {
    if (props.open) form.reset({ user_id: '' })
  }, [props.open, form])

  const mutation = useMutation({
    mutationFn: async (values: AssignFormValues) => {
      if (!props.board) return
      const result = await assignRemoteBoard(
        Number(values.user_id),
        props.board.board_id
      )
      if (!result.success) {
        throw createServerError(result, t('Failed to assign board'))
      }
    },
    onSuccess: async () => {
      toast.success(t('Board assigned'))
      props.onOpenChange(false)
      await queryClient.invalidateQueries({ queryKey: REMOTE_BOARDS_QUERY_KEY })
    },
  })

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Assign user')}
      description={t('Assign a user to board {{board}}.', {
        board: props.board?.board_id ?? '',
      })}
      contentClassName='sm:max-w-md'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='submit'
            form='remote-board-assign-form'
            disabled={mutation.isPending}
          >
            {mutation.isPending && <Spinner data-icon='inline-start' />}
            {t('Assign')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id='remote-board-assign-form'
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
        >
          <FormField
            control={form.control}
            name='user_id'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('User ID')}</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type='number'
                    inputMode='numeric'
                    min={1}
                    step={1}
                    autoComplete='off'
                  />
                </FormControl>
                <FormDescription>
                  {t('A user can be assigned to only one board at a time.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        </form>
      </Form>
    </Dialog>
  )
}
