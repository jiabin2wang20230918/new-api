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

import {
  SideDrawerSection,
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
  sideDrawerSwitchItemClassName,
} from '@/components/drawer-layout'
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
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { createServerError } from '@/lib/server-error-message'

import { createRemoteBoard, updateRemoteBoard } from '../api'
import { REMOTE_BOARD_STATUS, REMOTE_BOARDS_QUERY_KEY } from '../constants'
import {
  REMOTE_BOARD_FORM_DEFAULT_VALUES,
  type RemoteBoardFormValues,
  getRemoteBoardFormSchema,
  remoteBoardToFormValues,
} from '../lib/board-form'
import type { RemoteBoard } from '../types'

type RemoteBoardMutateDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRow?: RemoteBoard
  // Board ID prefilled when registering a new board.
  initialBoardId?: string
}

export function RemoteBoardMutateDrawer(props: RemoteBoardMutateDrawerProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isUpdate = !!props.currentRow
  const schema = useMemo(() => getRemoteBoardFormSchema(t), [t])

  const form = useForm<RemoteBoardFormValues>({
    resolver: zodResolver(schema),
    defaultValues: REMOTE_BOARD_FORM_DEFAULT_VALUES,
  })

  useEffect(() => {
    if (!props.open) return
    form.reset(
      props.currentRow
        ? remoteBoardToFormValues(props.currentRow)
        : {
            ...REMOTE_BOARD_FORM_DEFAULT_VALUES,
            board_id: props.initialBoardId ?? '',
          }
    )
  }, [props.open, props.currentRow, props.initialBoardId, form])

  const mutation = useMutation({
    mutationFn: async (values: RemoteBoardFormValues) => {
      const payload = {
        name: values.name,
        remark: values.remark.trim(),
        device_public_key: values.device_public_key.trim(),
        status: values.enabled
          ? REMOTE_BOARD_STATUS.ACTIVE
          : REMOTE_BOARD_STATUS.DISABLED,
      }
      const result = props.currentRow
        ? await updateRemoteBoard(props.currentRow.board_id, payload)
        : await createRemoteBoard({ ...payload, board_id: values.board_id })
      if (!result.success) {
        throw createServerError(
          result,
          isUpdate ? t('Failed to update board') : t('Failed to register board')
        )
      }
      return result.data
    },
    onSuccess: async () => {
      toast.success(isUpdate ? t('Board updated') : t('Board registered'))
      props.onOpenChange(false)
      await queryClient.invalidateQueries({ queryKey: REMOTE_BOARDS_QUERY_KEY })
    },
  })

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent className={sideDrawerContentClassName('sm:max-w-[560px]')}>
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle>
            {isUpdate ? t('Edit remote board') : t('Register remote board')}
          </SheetTitle>
          <SheetDescription>
            {isUpdate
              ? t('The board ID cannot be changed after registration.')
              : t('Register a new remote board that users can be assigned to.')}
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            id='remote-board-form'
            onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
            className={sideDrawerFormClassName()}
          >
            <fieldset disabled={mutation.isPending} className='contents'>
              <SideDrawerSection>
                <FormField
                  control={form.control}
                  name='board_id'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Board ID')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          disabled={isUpdate}
                          className='font-mono'
                          placeholder='board-01'
                          autoComplete='off'
                        />
                      </FormControl>
                      <FormDescription>
                        {t(
                          '1-64 characters: letters, digits, dot, underscore and hyphen'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='name'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Name')}</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={t('Enter a name')} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='remark'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Remark')}</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='device_public_key'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Device public key')}</FormLabel>
                      <FormControl>
                        <Textarea
                          {...field}
                          rows={4}
                          className='font-mono text-xs'
                          autoComplete='off'
                        />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'Optional. Public key reported by the board device.'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='enabled'
                  render={({ field }) => (
                    <FormItem className={sideDrawerSwitchItemClassName()}>
                      <FormLabel className='!mt-0'>{t('Enabled')}</FormLabel>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </SideDrawerSection>
            </fieldset>
          </form>
        </Form>
        <SheetFooter className={sideDrawerFooterClassName()}>
          <SheetClose render={<Button variant='outline' />}>
            {t('Close')}
          </SheetClose>
          <Button
            form='remote-board-form'
            type='submit'
            disabled={mutation.isPending}
          >
            {mutation.isPending ? t('Saving...') : t('Save changes')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
