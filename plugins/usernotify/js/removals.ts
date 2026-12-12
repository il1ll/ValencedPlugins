import { getModules } from '@valenced/modules/finders'
import {
	allOf,
	withoutProps,
	withProps,
} from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { settings } from './config'
import { groupIconUrl, groupName, guildIconUrl, store } from './discord'
import {
	friendRemovedNotice,
	groupRemovedNotice,
	serverRemovedNotice,
	showNotice,
} from './notify'
import type { PlaceInfo } from './notify'

type Cleanup = (fn: () => void) => void

const FRIEND = 1
const GROUP_DM = 3
const SELF_WINDOW_MS = 60_000
const selfActions = new Map<string, number>()
const guilds = new Map<string, PlaceInfo>()

function markSelf(id: unknown) {
	if (typeof id === 'string' && id) selfActions.set(id, Date.now())
}

function bySelf(id: string) {
	const at = selfActions.get(id)
	if (at === undefined) return false
	selfActions.delete(id)
	return Date.now() - at < SELF_WINDOW_MS
}
const groups = new Map<string, PlaceInfo>()

function rememberGuild(guild: any) {
	if (!guild?.id || !guild?.name) return
	guilds.set(guild.id, {
		id: guild.id,
		name: guild.name,
		icon: guildIconUrl(guild),
	})
}

function rememberGroup(channel: any) {
	if (!channel?.id || channel.type !== GROUP_DM) return
	groups.set(channel.id, {
		id: channel.id,
		name: groupName(channel),
		icon: groupIconUrl(channel),
	})
}

export function primePlaces() {
	for (const guild of Object.values(store('GuildStore')?.getGuilds?.() ?? {}))
		rememberGuild(guild)
	for (const channel of Object.values(
		store('ChannelStore')?.getMutablePrivateChannels?.() ?? {},
	))
		rememberGroup(channel)
}

function onRelationshipRemove(payload: any) {
	const relationship = payload?.relationship
	const id = relationship?.id ?? relationship?.user?.id
	if (!id) return
	if (relationship?.type !== FRIEND || !settings().notifyFriendRemoved) return
	if (bySelf(id)) return
	showNotice(friendRemovedNotice(id))
}

function onGuildDelete(payload: any) {
	const guild = payload?.guild
	const id = guild?.id
	if (!id || guild?.unavailable) return
	if (store('GuildAvailabilityStore')?.isUnavailable?.(id)) return
	const known = guilds.get(id)
	guilds.delete(id)
	if (bySelf(id)) return
	if (!known || !settings().notifyServerRemoved) return
	showNotice(serverRemovedNotice(known))
}

function onChannelDelete(payload: any) {
	const channel = payload?.channel
	const id = channel?.id
	if (!id || channel?.type !== GROUP_DM) return
	const known = groups.get(id)
	groups.delete(id)
	if (bySelf(id)) return
	if (!known || !settings().notifyGroupRemoved) return
	showNotice(groupRemovedNotice(known))
}

const onGuildCreate = (payload: any) => rememberGuild(payload?.guild)
const onChannelCreate = (payload: any) => rememberGroup(payload?.channel)
const onChannelUpdates = (payload: any) => {
	for (const channel of payload?.channels ?? []) rememberGroup(channel)
}

export const removalSubscriptions: [string, (payload: any) => void][] = [
	['RELATIONSHIP_REMOVE', onRelationshipRemove],
	['GUILD_DELETE', onGuildDelete],
	['CHANNEL_DELETE', onChannelDelete],
	['GUILD_CREATE', onGuildCreate],
	['GUILD_UPDATE', onGuildCreate],
	['CHANNEL_CREATE', onChannelCreate],
	['CHANNEL_UPDATES', onChannelUpdates],
	['CONNECTION_OPEN', primePlaces],
]

const SELF_ACTIONS: [string, string][] = [
	['leaveGuild', 'leaveGuild'],
	['removeRelationship', 'removeRelationship'],
	['removeFriend', 'removeFriend'],
	['closePrivateChannel', 'closePrivateChannel'],
	['leaveGroupDM', 'leaveGroupDM'],
]

function trackSelfActions(cleanup: Cleanup) {
	for (const [prop, method] of SELF_ACTIONS) {
		cleanup(
			getModules(
				allOf(
					withProps<any>(prop),
					withoutProps<any>('__userNotifyProbe__'),
				) as any,
				(mod: any) => {
					if (typeof mod?.[method] !== 'function') return
					cleanup(
						instead(mod, method, (args, fn) => {
							markSelf(args[0])
							return Reflect.apply(
								fn as (...a: unknown[]) => unknown,
								mod,
								args,
							)
						}),
					)
				},
			),
		)
	}
}

export function watchRemovals(cleanup: Cleanup) {
	trackSelfActions(cleanup)
	cleanup(() => {
		guilds.clear()
		groups.clear()
		selfActions.clear()
	})
}
