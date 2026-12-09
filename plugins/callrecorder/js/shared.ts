import { getStore, Stores } from '@valenced/discord/flux'
import { RootNavigationRef } from '@valenced/discord/modules/main_tabs_v2'
import {
	getModuleWithImportedPath,
	lookupModuleWithImportedPath,
} from '@valenced/discord/utils/modules/finders'
import { lookupModule } from '@valenced/modules/finders'
import {
	allOf,
	withDependencies,
	withName,
	withProps,
} from '@valenced/modules/finders/filters'
import { callNativeMethod } from '@valenced/modules/native'

export type CallKind = 'dm' | 'group' | 'guild'

export interface Recording {
	id: string
	startedAt: number
	title: string
	subtitle: string
	duration: number
	file: string
	size: number
	kind?: CallKind
	channelId?: string
	guildId?: string
	userId?: string
	icon?: string
}

export interface PlayerState {
	key: string | null
	position?: number
	duration?: number
	playing?: boolean
}

export interface CallInfo {
	kind: CallKind
	title: string
	subtitle: string
	channelId: string
	guildId?: string
	userId?: string
	icon?: string
}

export const listeners = new Set<() => void>()

export const PREFIX = 'com.coder.callrecorder.'

export function call<T = unknown>(name: string, args: unknown[] = []) {
	return (callNativeMethod as any)(PREFIX + name, args) as Promise<T>
}

const found: Record<string, any> = {}

export function keepStore(name: string, onFound?: (store: any) => void) {
	return getStore<any>(name, store => {
		found[name] = store
		onFound?.(store)
	})
}

export function store(name: string): any {
	return found[name] ?? (Stores as any)[name]
}

const CDN = 'https://cdn.discordapp.com'

function userName(id: string, guildId?: string) {
	const user = store('UserStore')?.getUser?.(id)
	const nick = guildId
		? store('GuildMemberStore')?.getNick?.(guildId, id)
		: null
	return nick || user?.globalName || user?.global_name || user?.username || null
}

function userAvatar(id: string): string | undefined {
	const user = store('UserStore')?.getUser?.(id)
	try {
		const url = user?.getAvatarURL?.(undefined, 128)
		if (typeof url === 'string') return url
	} catch {}
	return user?.avatar
		? `${CDN}/avatars/${id}/${user.avatar}.webp?size=128`
		: undefined
}

export function describeCall(channelId: string): CallInfo | null {
	const channel = store('ChannelStore')?.getChannel?.(channelId)
	if (!channel) return null
	const guildId: string | undefined = channel.guild_id ?? undefined
	if (guildId) {
		const guild = store('GuildStore')?.getGuild?.(guildId)
		return {
			kind: 'guild',
			title: channel.name || 'Voice Channel',
			subtitle: guild?.name ?? 'Server',
			channelId,
			guildId,
			icon: guild?.icon
				? `${CDN}/icons/${guildId}/${guild.icon}.webp?size=128`
				: undefined,
		}
	}
	const recipients: string[] = Array.isArray(channel.recipients)
		? channel.recipients
		: []
	if (channel.type === 1 && recipients[0]) {
		const userId = recipients[0]
		return {
			kind: 'dm',
			title: userName(userId) ?? 'Direct Message',
			subtitle: 'Direct Message',
			channelId,
			userId,
			icon: userAvatar(userId),
		}
	}
	const names = recipients
		.map(id => userName(id))
		.filter((name): name is string => !!name)
	return {
		kind: 'group',
		title: channel.name || names.join(', ') || 'Group',
		subtitle: 'Group',
		channelId,
		icon: channel.icon
			? `${CDN}/channel-icons/${channelId}/${channel.icon}.webp?size=128`
			: undefined,
	}
}

export function voiceChannelId(): string | null {
	return (
		store('SelectedChannelStore')?.getVoiceChannelId?.() ??
		store('RTCConnectionStore')?.getChannelId?.() ??
		null
	)
}

type Fn = (...args: any[]) => any

const PROFILE_PATH =
	'modules/user_profile/native/showUserProfileActionSheet.tsx'
const LINK_PATH = 'modules/links/native/handleSupportedURL.tsx'
const TRANSITION_PATH = 'modules/routing/transitionToChannel.tsx'
const PROFILE_LINK_TYPE = 'user-profile'

const { relative } = withDependencies

const PROFILE_DEPENDENCIES = () => [
	null,
	null,
	null,
	null,
	null,
	null,
	relative(1),
	relative(2),
	null,
	relative(3),
	null,
	null,
	2,
]

let profileSheet: Fn | undefined
let linkHandler: Fn | undefined
let channelTransition: Fn | undefined

function fromPath(path: string): any {
	try {
		return lookupModuleWithImportedPath<any>(path)[0]
	} catch {
		return undefined
	}
}

function find(filter: unknown): any {
	try {
		return (lookupModule as any)(filter)?.[0]
	} catch {
		return undefined
	}
}

function callable(value: any, name: string): Fn | undefined {
	if (typeof value === 'function') return value
	if (typeof value?.[name] === 'function') return value[name]
	if (typeof value?.default === 'function') return value.default
}

function loadProfileSheet(): Fn | undefined {
	return callable(
		find(
			allOf(
				withDependencies<any>(PROFILE_DEPENDENCIES()),
				withProps<any>('getUserProfileActionSheetKey'),
			),
		),
		'showUserProfileActionSheet',
	)
}

function findProfileSheet(): Fn | undefined {
	if (profileSheet) return profileSheet
	const byPath = fromPath(PROFILE_PATH)?.default
	const byKey = find(withProps<any>('getUserProfileActionSheetKey'))
	profileSheet =
		(typeof byPath === 'function' ? byPath : undefined) ??
		(typeof byKey?.default === 'function' ? byKey.default : undefined) ??
		callable(
			find(withName<any>('showUserProfileActionSheet')),
			'showUserProfileActionSheet',
		) ??
		loadProfileSheet()
	return profileSheet
}

function findLinkHandler(): Fn | undefined {
	if (linkHandler) return linkHandler
	linkHandler =
		callable(fromPath(LINK_PATH), 'handleSupportedURL') ??
		callable(find(withName<any>('handleSupportedURL')), 'handleSupportedURL')
	return linkHandler
}

function findChannelTransition(): Fn | undefined {
	if (channelTransition) return channelTransition
	const byPath = fromPath(TRANSITION_PATH)?.transitionToChannel
	const byProps = find(withProps<any>('transitionToChannel'))
	channelTransition =
		(typeof byPath === 'function' ? byPath : undefined) ??
		(typeof byProps?.transitionToChannel === 'function'
			? byProps.transitionToChannel
			: undefined)
	return channelTransition
}

export function watchNavigation(cleanup: (fn: () => void) => void) {
	cleanup(
		getModuleWithImportedPath<any>(PROFILE_PATH, module => {
			if (typeof module?.default === 'function') profileSheet = module.default
		}),
	)
	cleanup(
		getModuleWithImportedPath<any>(TRANSITION_PATH, module => {
			if (typeof module?.transitionToChannel === 'function')
				channelTransition = module.transitionToChannel
		}),
	)
	cleanup(
		getModuleWithImportedPath<any>(LINK_PATH, module => {
			if (typeof module?.default === 'function') linkHandler = module.default
		}),
	)
	cleanup(() => {
		profileSheet = undefined
		linkHandler = undefined
		channelTransition = undefined
	})
}

function leaveSettings(then: () => void) {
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
	if (left) setTimeout(then, 600)
	else then()
}

function showProfile(userId: string) {
	const show = findProfileSheet()
	if (show)
		try {
			return void show({ userId })
		} catch {
			profileSheet = undefined
		}
	const handle = findLinkHandler()
	if (handle)
		try {
			return void handle({ payload: { type: PROFILE_LINK_TYPE, userId } })
		} catch {
			linkHandler = undefined
		}
}

export function openProfile(userId: string) {
	if (!findProfileSheet() && !findLinkHandler()) return false
	leaveSettings(() => showProfile(userId))
	return true
}

export function openChannel(channelId: string) {
	if (!store('ChannelStore')?.getChannel?.(channelId)) return false
	const transition = findChannelTransition()
	if (!transition) return false
	leaveSettings(() => {
		try {
			transition(channelId)
		} catch {
			channelTransition = undefined
		}
	})
	return true
}

export function formatTime(ms: number) {
	const total = Math.max(0, Math.floor(ms / 1000))
	const h = Math.floor(total / 3600)
	const m = Math.floor((total % 3600) / 60)
	const s = total % 60
	const ss = String(s).padStart(2, '0')
	return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function formatSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(time: number) {
	const date = new Date(time)
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
