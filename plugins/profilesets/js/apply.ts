import { dispatch, S } from './shared'
import type { ProfileData } from './shared'

export interface ApplyResult {
	skipped: string[]
	kept: number
}

type Field = Exclude<keyof ProfileData, 'inherited' | 'primaryGuildId' | 'badgeOrder' | 'name'>

const FIELDS: [Field, string, unknown][] = [
	['pronouns', 'pendingPronouns', ''],
	['bio', 'pendingBio', ''],
	['themeColors', 'pendingThemeColors', null],
	['accentColor', 'pendingAccentColor', null],
	['displayNameStyles', 'pendingDisplayNameStyles', null],
	['avatarDecoration', 'pendingAvatarDecoration', null],
	['profileEffect', 'pendingProfileEffect', null],
	['profileFrame', 'pendingProfileFrame', null],
	['nameplate', 'pendingNameplate', null],
	['avatar', 'pendingAvatar', null],
	['banner', 'pendingBanner', null],
]

function currentBadges(): string[] {
	const user = S.UserStore.getCurrentUser()
	const badges: any[] = S.UserProfileStore?.getUserProfile?.(user.id)?.badges ?? []
	return badges.map(badge => badge?.id).filter((id: unknown): id is string => typeof id === 'string')
}

function orderBadges(saved: string[]): string[] | null {
	const owned = currentBadges()
	if (!owned.length) return null
	const known = new Set(owned)
	const order = saved.filter(id => known.has(id))
	for (const id of owned) if (!order.includes(id)) order.push(id)
	return order
}

export function applyProfile(data: ProfileData, guildId?: string): ApplyResult {
	const skipped: string[] = []
	const inherited = new Set(data.inherited ?? [])
	const changes: Record<string, unknown> = {}
	let kept = 0

	const set = (field: string, key: string, value: unknown, empty: unknown) => {
		if (inherited.has(field)) {
			if (guildId) changes[key] = empty
			else kept++
			return
		}
		changes[key] = value ?? empty
	}

	for (const [field, key, empty] of FIELDS) {
		if ((field === 'avatar' || field === 'banner') && !inherited.has(field) && !data[field]) {
			if (guildId) changes[key] = null
			continue
		}
		set(field, key, data[field], empty)
	}

	set('name', guildId ? 'pendingNickname' : 'pendingGlobalName', data.name, '')

	if (!guildId) {
		if (!inherited.has('primaryGuildId')) {
			if (data.primaryGuildId && !S.GuildStore?.getGuild?.(data.primaryGuildId)) skipped.push('Server Tag')
			else changes.pendingPrimaryGuildId = data.primaryGuildId ?? null
		}
		if (!inherited.has('badgeOrder') && data.badgeOrder?.length) {
			const order = orderBadges(data.badgeOrder)
			if (order) changes.pendingBadgeDisplayOrder = order
		}
	}

	if (Object.keys(changes).length)
		dispatch({
			type: 'USER_PROFILE_SETTINGS_SET_PENDING_CHANGES',
			...(guildId ? { guildId } : {}),
			...changes,
		})
	return { skipped, kept }
}
