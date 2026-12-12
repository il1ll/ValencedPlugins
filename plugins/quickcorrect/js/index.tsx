import { ToastActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { allOf, withProps, withoutProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { applyCorrection, parseCorrection } from './correct'
import SettingsPage from './settings'
import { bindStorage, defaults, settings } from './shared'
import type { Settings } from './shared'

type AnyFn = (...args: any[]) => any

const S = Stores as any

const EDITABLE_TYPES = new Set([0, 19])

function toast(text: string, critical = false) {
	ToastActionCreators.open('QUICK_CORRECT', { text, variant: critical ? 'critical' : 'success' } as any)
}

function lastOwnMessage(channelId: string): any {
	const me = S.UserStore?.getCurrentUser?.()?.id
	const list = S.MessageStore?.getMessages?.(channelId)
	const messages: any[] = list?.toArray?.() ?? list?._array ?? []
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index]
		if (message?.author?.id !== me) continue
		if (!EDITABLE_TYPES.has(message.type ?? 0)) return null
		if (message.state && message.state !== 'SENT') return null
		return message
	}
	return null
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage, logger }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		cleanup(() => bindStorage(undefined))

		cleanup(
			getModules(
				allOf(withProps<any>('sendMessage', 'editMessage'), withoutProps<any>('__quickCorrectProbe__')) as any,
				(actions: any) => {
					cleanup(
						instead(actions, 'sendMessage', (args, fn) => {
							const send = () => Reflect.apply(fn as AnyFn, actions, args)
							const s = settings()
							const channelId = args[0] as string
							const message = args[1] as any
							const content = typeof message?.content === 'string' ? message.content : ''
							const hasExtras =
								(Array.isArray(message?.stickerIds) && message.stickerIds.length) ||
								(Array.isArray(message?.attachments) && message.attachments.length)
							if (!s.enabled || !channelId || hasExtras) return send()
							const correction = parseCorrection(content, { after: s.after, before: s.before })
							if (!correction) return send()
							const target = lastOwnMessage(channelId)
							const fixed = target ? applyCorrection(target.content ?? '', correction, s.minimum / 100) : null
							if (!target || !fixed) {
								if (s.sendIfNoMatch) return send()
								toast(target ? 'No close word to fix.' : 'No message of yours to fix.', true)
								return Promise.resolve()
							}
							try {
								const result = Reflect.apply(actions.editMessage, actions, [channelId, target.id, { content: fixed }])
								if (s.toast) toast(`Fixed to "${correction.text}"`)
								return Promise.resolve(result)
							} catch (error) {
								logger.error('Quick Correct edit failed', error)
								return send()
							}
						}),
					)
				},
			),
		)
	},
	SettingsComponent: SettingsPage,
})
