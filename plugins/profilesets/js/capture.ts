import { INHERITABLE, S } from './shared'
import type { ProfileData } from './shared'

const CDN = 'https://cdn.discordapp.com'
const UPLOAD_LIMIT = 10 * 1024 * 1024
const SIZES = [4096, 2048, 1024, 512]

type Pending = Record<string, any>

function has(object: Pending, key: string) {
	return Object.prototype.hasOwnProperty.call(object, key)
}

function pick<T>(pending: Pending, key: string, fallback: T): T {
	return has(pending, key) ? (pending[key] as T) : fallback
}

function mimeOf(url: string) {
	if (/\.gif(\?|$)/.test(url)) return 'image/gif'
	if (/\.webp(\?|$)/.test(url)) return 'image/webp'
	if (/\.jpe?g(\?|$)/.test(url)) return 'image/jpeg'
	return 'image/png'
}

async function toDataUri(url: string): Promise<string | null> {
	try {
		const response = await fetch(url)
		if (!response.ok) return null
		const blob = await response.blob()
		const raw: string = await new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onloadend = () => resolve(String(reader.result))
			reader.onerror = () => reject(reader.error)
			reader.readAsDataURL(blob)
		})
		const comma = raw.indexOf(',')
		if (comma === -1) return null
		return `data:${mimeOf(url)};base64,${raw.slice(comma + 1)}`
	} catch {
		return null
	}
}

const byteSize = (dataUri: string) => ((dataUri.length - dataUri.indexOf(',') - 1) * 3) / 4

async function bestImage(base: string): Promise<string | null> {
	let smallest: string | null = null
	for (const size of SIZES) {
		const result = await toDataUri(`${base}?size=${size}`)
		if (!result) continue
		if (byteSize(result) <= UPLOAD_LIMIT) return result
		if (!smallest || result.length < smallest.length) smallest = result
	}
	return smallest
}

function imageValue(value: unknown): string | null {
	if (typeof value === 'string') return value
	if (value && typeof value === 'object' && typeof (value as any).imageUri === 'string')
		return (value as any).imageUri
	return null
}

async function resolveImage(
	value: unknown,
	userId: string,
	kind: 'avatars' | 'banners',
	guildId?: string,
): Promise<string | null> {
	const image = imageValue(value)
	if (!image) return null
	if (image.startsWith('data:')) return image
	if (/^https?:\/\//.test(image)) return toDataUri(image)
	const ext = image.startsWith('a_') ? 'gif' : 'png'
	if (guildId) {
		const guild = await bestImage(`${CDN}/guilds/${guildId}/users/${userId}/${kind}/${image}.${ext}`)
		if (guild) return guild
	}
	return bestImage(`${CDN}/${kind}/${userId}/${image}.${ext}`)
}

function normalizeStyles(value: any): ProfileData['displayNameStyles'] {
	if (!value) return null
	const fontId = value.fontId ?? value.font_id
	const effectId = value.effectId ?? value.effect_id
	if (typeof fontId !== 'number' || typeof effectId !== 'number') return null
	return { fontId, effectId, colors: Array.isArray(value.colors) ? [...value.colors] : [] }
}

function plain(value: unknown): Record<string, unknown> | null {
	if (!value || typeof value !== 'object') return null
	try {
		return JSON.parse(JSON.stringify(value))
	} catch {
		return null
	}
}

export async function avatarThumb(guildId?: string): Promise<string | null> {
	const user = S.UserStore.getCurrentUser()
	const member = guildId ? S.GuildMemberStore?.getMember?.(guildId, user.id) : null
	const hash = (guildId && member?.avatar) || user.avatar
	if (!hash) return null
	const path =
		guildId && member?.avatar
			? `${CDN}/guilds/${guildId}/users/${user.id}/avatars/${hash}.png?size=64`
			: `${CDN}/avatars/${user.id}/${hash}.png?size=64`
	return toDataUri(path)
}

export async function bannerThumb(guildId?: string): Promise<string | null> {
	const user = S.UserStore.getCurrentUser()
	const guildBanner = guildId ? S.UserProfileStore?.getGuildMemberProfile?.(user.id, guildId)?.banner : null
	const hash = guildBanner || S.UserProfileStore?.getUserProfile?.(user.id)?.banner
	if (!hash) return null
	const path = guildBanner
		? `${CDN}/guilds/${guildId}/users/${user.id}/banners/${hash}.png?size=480`
		: `${CDN}/banners/${user.id}/${hash}.png?size=480`
	return toDataUri(path)
}

export async function captureProfile(guildId?: string): Promise<ProfileData> {
	const user = S.UserStore.getCurrentUser()
	const settings = S.UserProfileSettingsStore
	const pending: Pending = (guildId ? settings?.getPendingChanges?.(guildId) : settings?.getPendingChanges?.()) ?? {}
	const baseProfile = S.UserProfileStore?.getUserProfile?.(user.id)
	const guildProfile = guildId ? S.UserProfileStore?.getGuildMemberProfile?.(user.id, guildId) : null
	const profile = guildId ? guildProfile : baseProfile
	const member = guildId ? S.GuildMemberStore?.getMember?.(guildId, user.id) : null

	const avatarSource = pick(pending, 'pendingAvatar', guildId ? (member?.avatar ?? null) : (user.avatar ?? null))
	const bannerSource = pick(pending, 'pendingBanner', guildId ? (guildProfile?.banner ?? null) : (baseProfile?.banner ?? null))

	const [avatar, banner] = await Promise.all([
		resolveImage(avatarSource, user.id, 'avatars', guildId && avatarSource === member?.avatar ? guildId : undefined),
		resolveImage(bannerSource, user.id, 'banners', guildId && bannerSource === guildProfile?.banner ? guildId : undefined),
	])

	const badges: any[] = Array.isArray(baseProfile?.badges) ? baseProfile.badges : []

	const data: ProfileData = {
		avatar,
		banner,
		name: guildId
			? pick(pending, 'pendingNickname', member?.nick ?? null)
			: pick(pending, 'pendingGlobalName', user.globalName ?? null),
		pronouns: pick(pending, 'pendingPronouns', profile?.pronouns ?? null),
		bio: pick(pending, 'pendingBio', profile?.bio ?? null),
		themeColors: pick(pending, 'pendingThemeColors', profile?.themeColors ?? null),
		accentColor: pick(pending, 'pendingAccentColor', profile?.accentColor ?? null),
		displayNameStyles: normalizeStyles(
			pick(pending, 'pendingDisplayNameStyles', guildId ? member?.displayNameStyles : user.displayNameStyles),
		),
		avatarDecoration: plain(
			pick(pending, 'pendingAvatarDecoration', guildId ? member?.avatarDecoration : user.avatarDecorationData),
		),
		profileEffect: plain(pick(pending, 'pendingProfileEffect', profile?.profileEffect ?? null)),
		profileFrame: plain(pick(pending, 'pendingProfileFrame', profile?.profileFrame ?? null)),
		nameplate: plain(
			pick(pending, 'pendingNameplate', guildId ? member?.collectibles?.nameplate : user.collectibles?.nameplate),
		),
		primaryGuildId: guildId
			? null
			: pick(pending, 'pendingPrimaryGuildId', user.primaryGuild?.identityGuildId ?? null),
		badgeOrder: guildId
			? null
			: pick(
					pending,
					'pendingBadgeDisplayOrder',
					badges.map(badge => badge?.id).filter((id: unknown) => typeof id === 'string'),
				),
	}
	if (guildId) {
		const empty = (value: unknown) =>
			value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
		data.inherited = [
			...INHERITABLE.filter(key => empty(data[key])),
			'primaryGuildId',
			'badgeOrder',
		]
	}
	return data
}
