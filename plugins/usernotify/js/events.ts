import { settings } from './config'
import {
	currentUserId,
	describePlace,
	getTrackedIds,
	messagePreview,
	openChannelId,
	store,
} from './discord'
import {
	closeWhere,
	conversationKey,
	findByKey,
	messageNotice,
	showNotice,
	statusNotice,
	typingNotice,
} from './notify'

type Tracked = { kind: 'message' | 'typing'; count: number }

const conversations = new Map<string, Tracked>()
const lastStatuses: Record<string, string | undefined> = {}

function watched(
	userId: string | undefined,
	channelId?: string,
): userId is string {
	if (!userId || userId === currentUserId() || !getTrackedIds().has(userId))
		return false
	return !(
		channelId &&
		settings().quietInOpenChat &&
		channelId === openChannelId()
	)
}

function onMessage(payload: any) {
	const message = payload?.message
	const userId = message?.author?.id
	const channelId = message?.channel_id
	if (
		!settings().notifyMessages ||
		payload?.optimistic ||
		!channelId ||
		!watched(userId, channelId)
	)
		return
	const place = describePlace(channelId)
	if (!place) return

	const key = conversationKey(userId, channelId)
	const previous = conversations.get(key)
	const count =
		previous?.kind === 'message' && settings().groupMessages && findByKey(key)
			? previous.count + 1
			: 1
	conversations.set(key, { kind: 'message', count })

	const notice = messageNotice(
		userId,
		channelId,
		place,
		messagePreview(message),
		count,
		message.id,
		() => conversations.delete(key),
	)
	showNotice(notice)
}

function onTyping(payload: any) {
	const userId = payload?.userId
	const channelId = payload?.channelId
	if (!settings().notifyTyping || !channelId || !watched(userId, channelId))
		return
	const place = describePlace(channelId)
	if (!place) return

	const key = conversationKey(userId, channelId)
	if (conversations.get(key)?.kind === 'message' && findByKey(key)) return
	conversations.set(key, { kind: 'typing', count: 0 })

	showNotice({
		...typingNotice(userId, channelId, place),
		onDismiss: () => conversations.delete(key),
	})
}

function onPresence(userId: string | undefined, status: string | undefined) {
	if (!userId || !status || !getTrackedIds().has(userId)) return
	if (lastStatuses[userId] === status) return
	lastStatuses[userId] = status
	if (!settings().notifyStatus) return
	showNotice(statusNotice(userId, status))
}

function onPresenceUpdate(payload: any) {
	onPresence(payload?.user?.id, payload?.status)
}

function onPresenceUpdates(payload: any) {
	for (const update of payload?.updates ?? [])
		onPresence(update?.user?.id, update?.status)
}

function onChannelSelect(payload: any) {
	const channelId = payload?.channelId
	if (!channelId || !settings().quietInOpenChat) return
	closeWhere(key => key.startsWith('chat:') && key.endsWith(`:${channelId}`))
}

export const subscriptions: [string, (payload: any) => void][] = [
	['PRESENCE_UPDATE', onPresenceUpdate],
	['PRESENCE_UPDATES', onPresenceUpdates],
	['MESSAGE_CREATE', onMessage],
	['TYPING_START', onTyping],
	['CHANNEL_SELECT', onChannelSelect],
]

export function primeStatuses() {
	const presence = store('PresenceStore')
	for (const id of getTrackedIds()) lastStatuses[id] = presence?.getStatus?.(id)
}

export function resetEvents() {
	conversations.clear()
	for (const id of Object.keys(lastStatuses)) delete lastStatuses[id]
}
