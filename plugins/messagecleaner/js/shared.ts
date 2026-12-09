import { ToastActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import { RootNavigationRef } from '@valenced/discord/modules/main_tabs_v2'
import { lookupModuleWithImportedPath } from '@valenced/discord/utils/modules/finders'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	delay: number
	variation: number
	rateWait: number
	olderOnly: boolean
	olderDays: number
	includeHeld: boolean
	skipPinned: boolean
	progressToasts: boolean
}

export const defaults: Settings = {
	delay: 2.5,
	variation: 50,
	rateWait: 5,
	olderOnly: false,
	olderDays: 7,
	includeHeld: true,
	skipPinned: true,
	progressToasts: true,
}

export type Phase =
	| 'scanning'
	| 'deleting'
	| 'waiting'
	| 'done'
	| 'stopped'
	| 'failed'

export interface Job {
	channelId: string
	channelName: string
	phase: Phase
	deleted: number
	skipped: number
	scanned: number
	startedAt: number
	endedAt?: number
	note: string
}

let storage: JsonStorage<Settings> | undefined

export function bindStorage(value: JsonStorage<Settings> | undefined) {
	storage = value
}

export const settings = (): Settings => ({ ...defaults, ...storage?.cache })

export const useSettings = (): Settings => ({ ...defaults, ...storage?.use() })

export const save = (patch: Partial<Settings>) => {
	void storage?.set(patch)
}

export let job: Job | null = null
let running = false
let wake: (() => void) | null = null
const listeners = new Set<() => void>()

export function subscribe(listener: () => void) {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

function emit() {
	for (const listener of listeners) listener()
}

function update(patch: Partial<Job>) {
	if (!job) return
	job = { ...job, ...patch }
	emit()
}

export const isRunning = () => running

export function toast(text: string, critical = false) {
	ToastActionCreators.open('MESSAGE_CLEANER', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function api(): any {
	const [module] = lookupModule(withProps<any>('getAPIBaseURL', 'get', 'del'))
	if (!module) throw new Error('Discord API module not found')
	return module
}

function sleep(ms: number) {
	return new Promise<void>(resolve => {
		const timer = setTimeout(() => {
			wake = null
			resolve()
		}, ms)
		wake = () => {
			clearTimeout(timer)
			wake = null
			resolve()
		}
	})
}

export function pauseFor() {
	const s = settings()
	const base = Math.max(0.2, s.delay) * 1000
	const extra = base * (Math.max(0, s.variation) / 100) * Math.random()
	return base + extra
}

const EPOCH = 1420070400000n

export function snowflakeTime(id: string) {
	try {
		return Number((BigInt(id) >> 22n) + EPOCH)
	} catch {
		return 0
	}
}

function retryAfter(error: any) {
	const body = error?.body
	const seconds =
		typeof body?.retry_after === 'number'
			? body.retry_after
			: Number(error?.headers?.['retry-after'] ?? 0)
	return Number.isFinite(seconds) ? seconds * 1000 : 0
}

async function call<T>(run: () => Promise<T>): Promise<T> {
	while (running) {
		try {
			return await run()
		} catch (error: any) {
			if (error?.status !== 429) throw error
			const wait = Math.max(retryAfter(error), settings().rateWait * 1000)
			const seconds = Math.ceil(wait / 1000)
			toast(`Rate limited, waiting ${seconds}s`, true)
			update({ phase: 'waiting', note: `Rate limited, waiting ${seconds}s` })
			await sleep(wait)
			if (running) update({ phase: 'deleting', note: '' })
		}
	}
	throw new Error('stopped')
}

function channelName(channelId: string) {
	const channel = (Stores as any).ChannelStore?.getChannel?.(channelId)
	if (!channel) return 'this chat'
	if (channel.name) return channel.name
	const ids: string[] = Array.isArray(channel.recipients)
		? channel.recipients
		: []
	const names = ids
		.map(id => {
			const user = (Stores as any).UserStore?.getUser?.(id)
			return user?.globalName || user?.username
		})
		.filter(Boolean)
	return names.join(', ') || 'this chat'
}

export function channelExists(channelId: string) {
	return !!(Stores as any).ChannelStore?.getChannel?.(channelId)
}

function transition(): ((id: string) => void) | undefined {
	try {
		const byPath = lookupModuleWithImportedPath<any>(
			'modules/routing/transitionToChannel.tsx',
		)[0]?.transitionToChannel
		if (typeof byPath === 'function') return byPath
	} catch {}
	try {
		const byProps = lookupModule(withProps<any>('transitionToChannel'))[0]
			?.transitionToChannel
		if (typeof byProps === 'function') return byProps
	} catch {}
}

export function openChannel(channelId: string) {
	const go = transition()
	if (!go || !channelExists(channelId)) {
		toast('This chat is not available anymore', true)
		return
	}
	let left = false
	try {
		const ref: any = RootNavigationRef.getRootNavigationRef()
		for (let i = 0; i < 12; i++) {
			const state = ref?.getRootState?.()
			if (!state || !(state.index > 0) || !ref.canGoBack?.()) break
			ref.goBack()
			left = true
		}
	} catch {}
	const run = () => {
		try {
			go(channelId)
		} catch {}
	}
	if (left) setTimeout(run, 600)
	else run()
}

export function stop() {
	if (!running) return
	running = false
	wake?.()
}

async function remove(channelId: string, messageId: string) {
	try {
		await call(() =>
			api().del({
				url: `/channels/${channelId}/messages/${messageId}`,
				retries: 0,
			}),
		)
		return true
	} catch (error: any) {
		if (!running) throw error
		return false
	}
}

function eligible(message: any, self: string, cutoff: number, s: Settings) {
	if (message?.author?.id !== self) return false
	if (s.skipPinned && message.pinned) return false
	const time = message.timestamp
		? Date.parse(message.timestamp)
		: snowflakeTime(message.id)
	return time < cutoff
}

export async function start(channelId: string, held: any | null) {
	if (running) {
		toast('Already deleting, stop it first', true)
		return
	}
	const self: string | undefined = (Stores as any).UserStore?.getCurrentUser?.()
		?.id
	if (!self) {
		toast('Could not find your account', true)
		return
	}
	const s = settings()
	const cutoff = s.olderOnly
		? Date.now() - s.olderDays * 86_400_000
		: Number.POSITIVE_INFINITY
	running = true
	job = {
		channelId,
		channelName: channelName(channelId),
		phase: 'scanning',
		deleted: 0,
		skipped: 0,
		scanned: 0,
		startedAt: Date.now(),
		note: '',
	}
	emit()
	toast(`Deleting your messages in ${job.channelName}`)

	const count = (ok: boolean) => {
		if (!job) return
		if (ok) {
			update({ deleted: job.deleted + 1 })
			if (s.progressToasts && job.deleted % 25 === 0)
				toast(`Deleted ${job.deleted} messages so far`)
		} else update({ skipped: job.skipped + 1 })
	}

	try {
		if (s.includeHeld && held?.id && eligible(held, self, cutoff, s)) {
			update({ phase: 'deleting' })
			count(await remove(channelId, held.id))
			if (running) await sleep(pauseFor())
		}
		let before: string | undefined = held?.id
		while (running) {
			update({ phase: 'scanning' })
			const response: any = await call(() =>
				api().get({
					url: `/channels/${channelId}/messages`,
					query: before ? { limit: 100, before } : { limit: 100 },
					retries: 0,
				}),
			)
			const page: any[] = Array.isArray(response?.body) ? response.body : []
			if (!page.length) break
			before = page[page.length - 1].id
			update({ scanned: (job?.scanned ?? 0) + page.length })
			for (const message of page) {
				if (!running) break
				if (!eligible(message, self, cutoff, s)) continue
				update({ phase: 'deleting' })
				count(await remove(channelId, message.id))
				if (running) await sleep(pauseFor())
			}
			if (running) await sleep(1000)
		}
		const stopped = !running
		running = false
		update({
			phase: stopped ? 'stopped' : 'done',
			note: '',
			endedAt: Date.now(),
		})
		toast(
			stopped
				? `Stopped, deleted ${job?.deleted ?? 0} messages`
				: `Done, deleted ${job?.deleted ?? 0} messages`,
		)
	} catch (error: any) {
		const stopped = !running
		running = false
		if (stopped) {
			update({ phase: 'stopped', note: '', endedAt: Date.now() })
			toast(`Stopped, deleted ${job?.deleted ?? 0} messages`)
		} else {
			const reason = error?.body?.message ?? error?.message ?? 'Unknown error'
			update({ phase: 'failed', note: String(reason), endedAt: Date.now() })
			toast(`Stopped: ${reason}`, true)
		}
	}
}
