import { Stores } from '@valenced/discord/flux'
import {
	getModuleWithImportedPath,
	lookupModuleWithImportedPath,
} from '@valenced/discord/utils/modules/finders'
import { lookupModule } from '@valenced/modules/finders'
import {
	allOf,
	withDependencies,
	withName,
	withoutProps,
	withProps,
} from '@valenced/modules/finders/filters'
import { settings } from './config'

export const store = (name: string) => (Stores as any)[name] as any

export const currentUserId = (): string | undefined =>
	store('UserStore')?.getCurrentUser?.()?.id

export const openChannelId = (): string | undefined =>
	store('SelectedChannelStore')?.getChannelId?.() ?? undefined

const TRACKED_TTL_MS = 3000
let trackedCache: { key: string; at: number; ids: Set<string> } | undefined

export function getTrackedIds() {
	const current = settings()
	const key = `${current.trackFriends ? 1 : 0}|${current.userIds.join(',')}`
	const now = Date.now()
	if (
		trackedCache &&
		trackedCache.key === key &&
		now - trackedCache.at < TRACKED_TTL_MS
	)
		return trackedCache.ids
	const ids = new Set<string>(current.userIds)
	if (current.trackFriends)
		for (const id of store('RelationshipStore')?.getFriendIDs?.() ?? [])
			ids.add(id)
	trackedCache = { key, at: now, ids }
	return ids
}

export function getName(id: string): string {
	const user = store('UserStore')?.getUser?.(id)
	return user?.globalName || user?.username || id
}

export function getAvatarUrl(id: string): string {
	const user = store('UserStore')?.getUser?.(id)
	try {
		const url = user?.getAvatarURL?.(undefined, 128, false)
		if (typeof url === 'string' && url) return url
	} catch {}
	if (user?.avatar)
		return `https://cdn.discordapp.com/avatars/${id}/${user.avatar}.png?size=128`
	let index = 0
	try {
		index = Number((BigInt(id) >> 22n) % 6n)
	} catch {}
	return `https://cdn.discordapp.com/embed/avatars/${index}.png`
}

export interface Place {
	guildName?: string
	channelName?: string
	kind: 'server' | 'dm' | 'group'
}

export function describePlace(channelId: string): Place | undefined {
	const channel = store('ChannelStore')?.getChannel?.(channelId)
	if (!channel) return
	if (channel.guild_id) {
		const guild = store('GuildStore')?.getGuild?.(channel.guild_id)
		return {
			kind: 'server',
			guildName: guild?.name ?? 'server',
			channelName: channel.name,
		}
	}
	return {
		kind: channel.type === 3 ? 'group' : 'dm',
		channelName: channel.name,
	}
}

const TRANSITION_PATH = 'modules/routing/transitionToChannel.tsx'
const ROUTER_PATH = 'modules/routing/router_utils.tsx'
const PROFILE_PATH =
	'modules/user_profile/native/showUserProfileActionSheet.tsx'
const LINK_HANDLER_PATH = 'modules/links/native/handleSupportedURL.tsx'
const AVATAR_VIEWER_PATH =
	'modules/user_profile/native/openUserProfileAvatarMediaViewer.tsx'
const MEDIA_MODAL_PATH =
	'modules/media_viewer/native/components/openMediaModal.tsx'
const PROFILE_LINK_TYPE = 'user-profile'

type Fn = (...args: any[]) => any

const fromPath = (path: string) => lookupModuleWithImportedPath<any>(path)[0]

const callable = (value: any, name: string): Fn | undefined => {
	if (typeof value === 'function') return value
	if (typeof value?.[name] === 'function') return value[name]
	if (typeof value?.default === 'function') return value.default
}

let profileSheet: Fn | undefined
let linkHandler: Fn | undefined
let avatarViewer: Fn | undefined
let mediaModal: Fn | undefined
let channelTransition: Fn | undefined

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

function loadProfileSheet(): Fn | undefined {
	try {
		const [found] = lookupModule(
			allOf(
				withDependencies<any>(PROFILE_DEPENDENCIES()),
				withProps<any>('getUserProfileActionSheetKey'),
			),
		)
		return callable(found, 'showUserProfileActionSheet')
	} catch {}
}

function findProfileSheet(): Fn | undefined {
	if (profileSheet) return profileSheet
	const byPath = fromPath(PROFILE_PATH)?.default
	const [byKey] = lookupModule(
		allOf(
			withProps<any>('getUserProfileActionSheetKey'),
			withoutProps<any>('__userNotifyProbe__'),
		) as any,
	)
	const [byName] = lookupModule(withName<any>('showUserProfileActionSheet'))
	profileSheet =
		(typeof byPath === 'function' ? byPath : undefined) ??
		(typeof byKey?.default === 'function' ? byKey.default : undefined) ??
		callable(byName, 'showUserProfileActionSheet') ??
		loadProfileSheet()
	return profileSheet
}

function findLinkHandler(): Fn | undefined {
	if (linkHandler) return linkHandler
	const byPath = fromPath(LINK_HANDLER_PATH)?.default
	const [byName] = lookupModule(withName<any>('handleSupportedURL'))
	linkHandler =
		(typeof byPath === 'function' ? byPath : undefined) ??
		callable(byName, 'handleSupportedURL')
	return linkHandler
}

function findChannelTransition(): Fn | undefined {
	if (channelTransition) return channelTransition
	const byPath = fromPath(TRANSITION_PATH)?.transitionToChannel
	const [byProps] = lookupModule(
		allOf(
			withProps<any>('transitionToChannel'),
			withoutProps<any>('__userNotifyProbe__'),
		) as any,
	)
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
		getModuleWithImportedPath<any>(LINK_HANDLER_PATH, module => {
			if (typeof module?.default === 'function') linkHandler = module.default
		}),
	)
	cleanup(
		getModuleWithImportedPath<any>(AVATAR_VIEWER_PATH, module => {
			if (typeof module?.default === 'function') avatarViewer = module.default
		}),
	)
	cleanup(
		getModuleWithImportedPath<any>(MEDIA_MODAL_PATH, module => {
			const open = callable(module, 'openMediaModal')
			if (open) mediaModal = open
		}),
	)
	cleanup(() => {
		avatarViewer = undefined
		mediaModal = undefined
		profileSheet = undefined
		linkHandler = undefined
		channelTransition = undefined
	})
}

export function openChannel(channelId: string) {
	const transition = findChannelTransition()
	if (transition) return void transition(channelId)
	const channel = store('ChannelStore')?.getChannel?.(channelId)
	const guildId: string = channel?.guild_id ?? '@me'
	const router =
		fromPath(ROUTER_PATH) ??
		lookupModule(
			allOf(
				withProps<any>('transitionToGuild'),
				withoutProps<any>('__userNotifyProbe__'),
			) as any,
		)[0]
	if (typeof router?.transitionToGuild === 'function')
		return void router.transitionToGuild(guildId, channelId)
	if (typeof router?.transitionTo === 'function')
		return void router.transitionTo(`/channels/${guildId}/${channelId}`)
	throw new Error('Could not open the chat')
}

export function openMessage(channelId: string, messageId: string) {
	const channel = store('ChannelStore')?.getChannel?.(channelId)
	const guildId: string = channel?.guild_id ?? '@me'
	const router =
		fromPath(ROUTER_PATH) ??
		lookupModule(
			allOf(
				withProps<any>('transitionToGuild'),
				withoutProps<any>('__userNotifyProbe__'),
			) as any,
		)[0]
	if (typeof router?.transitionToGuild === 'function')
		return void router.transitionToGuild(guildId, channelId, messageId)
	if (typeof router?.transitionTo === 'function')
		return void router.transitionTo(
			`/channels/${guildId}/${channelId}/${messageId}`,
		)
	openChannel(channelId)
}

function bigAvatarUrl(userId: string): string {
	const user = store('UserStore')?.getUser?.(userId)
	try {
		const url = user?.getAvatarURL?.(undefined, 1024, true)
		if (typeof url === 'string' && url) return url
	} catch {}
	return getAvatarUrl(userId).replace(/size=\d+/, 'size=1024')
}

export function openAvatar(userId: string) {
	const user = store('UserStore')?.getUser?.(userId)
	const viewer =
		avatarViewer ??
		callable(fromPath(AVATAR_VIEWER_PATH), 'openUserProfileAvatarMediaViewer')
	if (user && viewer) return void viewer({ user })
	const open =
		mediaModal ?? callable(fromPath(MEDIA_MODAL_PATH), 'openMediaModal')
	if (open)
		return void open({
			initialSources: [
				{
					uri: bigAvatarUrl(userId),
					mediaIndex: 0,
					width: 1024,
					height: 1024,
					accessoryType: 'embed',
				},
			],
			originViewOrOriginLayout: { x: 0, y: 0, width: 0, height: 0 },
			analyticsSource: 'user_profile_avatar',
			openAs: 'action-sheet',
			shareable: false,
		})
	openProfile(userId)
}

export function guildIconUrl(guild: any): string | undefined {
	if (!guild?.id || !guild?.icon) return
	return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`
}

export function groupIconUrl(channel: any): string | undefined {
	if (channel?.id && channel?.icon)
		return `https://cdn.discordapp.com/channel-icons/${channel.id}/${channel.icon}.png?size=128`
	const first = channel?.recipients?.[0]
	return first
		? getAvatarUrl(typeof first === 'string' ? first : first.id)
		: undefined
}

export function groupName(channel: any): string {
	if (channel?.name) return channel.name
	const names = (channel?.recipients ?? [])
		.map((entry: any) => getName(typeof entry === 'string' ? entry : entry?.id))
		.filter(Boolean)
	return names.length ? names.join(', ') : 'a group'
}

export function openProfile(userId: string) {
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
	throw new Error('Could not open the profile')
}

const MENTION = /<@!?(\d+)>/g
const CHANNEL_MENTION = /<#(\d+)>/g
const CUSTOM_EMOJI = /<a?(:\w+:)\d+>/g

export function messagePreview(message: any): string {
	const parts: string[] = []
	const text = String(message?.content ?? '')
		.replace(MENTION, (_, id) => '@' + getName(id))
		.replace(
			CHANNEL_MENTION,
			(_, id) =>
				'#' + (store('ChannelStore')?.getChannel?.(id)?.name ?? 'channel'),
		)
		.replace(CUSTOM_EMOJI, '$1')
		.replace(/\s+/g, ' ')
		.trim()
	if (text) parts.push(text)
	const files = Array.isArray(message?.attachments)
		? message.attachments.length
		: 0
	if (files)
		parts.push(files === 1 ? '📎 Attachment' : `📎 ${files} attachments`)
	const stickers =
		message?.sticker_items?.length ?? message?.stickers?.length ?? 0
	if (stickers) parts.push('🏷️ Sticker')
	if (!text && Array.isArray(message?.embeds) && message.embeds.length)
		parts.push('🔗 Embed')
	const preview = parts.join(' · ')
	return preview.length > 140 ? preview.slice(0, 139) + '…' : preview
}
