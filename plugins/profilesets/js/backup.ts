import { callNativeMethod } from '@valenced/modules/native'
import { INHERITABLE, newId, saveSets, sets, writeData } from './shared'
import type { ProfileData, ProfileSet } from './shared'

const call = callNativeMethod as unknown as (name: string, args: unknown[]) => Promise<any>

const THUMB_LIMIT = 300 * 1024

export async function exportBackup(): Promise<string> {
	if (!sets().length) throw new Error('There are no sets to back up.')
	return call('com.coder.profilesets.exportZip', [JSON.stringify({ format: 1, sets: sets() })])
}

function uniqueId(taken: Set<string>, wanted?: string) {
	let id = wanted && !taken.has(wanted) ? wanted : newId()
	while (taken.has(id)) id = newId()
	taken.add(id)
	return id
}

export async function importBackup(): Promise<number | null> {
	const picked = await call('com.coder.profilesets.importZip', [])
	if (!picked) return null
	let parsed: any
	try {
		parsed = JSON.parse(picked.index)
	} catch {
		throw new Error('This backup is damaged.')
	}
	const incoming: ProfileSet[] = Array.isArray(parsed?.sets) ? parsed.sets : []
	const files: Record<string, string> = picked.files ?? {}
	const taken = new Set(sets().map(set => set.id))
	const added: ProfileSet[] = []
	for (const set of incoming) {
		if (typeof set?.id !== 'string' || typeof set?.name !== 'string') continue
		const raw = files[set.id]
		if (!raw) continue
		let data: ProfileData
		try {
			data = JSON.parse(raw)
		} catch {
			continue
		}
		const id = uniqueId(taken, set.id)
		await writeData(id, data)
		added.push({ ...set, id })
	}
	if (!added.length) throw new Error('No sets were found in this backup.')
	await saveSets([...sets(), ...added])
	return added.length
}

function str(value: unknown): string | null {
	return typeof value === 'string' ? value : null
}

function fromEquicord(preset: any, server: boolean): ProfileData {
	const has = (key: string) => preset[key] !== undefined
	const styles = preset.displayNameStyles
	const fontId = styles?.fontId ?? styles?.font_id
	const effectId = styles?.effectId ?? styles?.effect_id
	const data: ProfileData = {
		avatar: str(preset.avatarDataUrl)?.startsWith('data:') ? preset.avatarDataUrl : null,
		banner: str(preset.bannerDataUrl)?.startsWith('data:') ? preset.bannerDataUrl : null,
		name: str(preset.globalName),
		pronouns: str(preset.pronouns),
		bio: str(preset.bio),
		themeColors: Array.isArray(preset.themeColors) ? preset.themeColors : null,
		accentColor: typeof preset.accentColor === 'number' ? preset.accentColor : null,
		displayNameStyles:
			typeof fontId === 'number' && typeof effectId === 'number'
				? { fontId, effectId, colors: Array.isArray(styles.colors) ? styles.colors : [] }
				: null,
		avatarDecoration: preset.avatarDecoration ?? null,
		profileEffect: preset.profileEffect ?? null,
		profileFrame: null,
		nameplate: preset.nameplate ?? null,
		primaryGuildId: str(preset.primaryGuildId),
		badgeOrder: null,
	}
	const missing = (key: string) => !has(key === 'avatar' ? 'avatarDataUrl' : key === 'banner' ? 'bannerDataUrl' : key === 'name' ? 'globalName' : key)
	const inherited = new Set<string>(['profileFrame', 'badgeOrder'])
	for (const key of INHERITABLE) if (missing(key)) inherited.add(key)
	if (!has('primaryGuildId')) inherited.add('primaryGuildId')
	if (server) {
		inherited.add('primaryGuildId')
		const empty = (value: unknown) => value === null || value === '' || (Array.isArray(value) && !value.length)
		for (const key of INHERITABLE) if (empty(data[key])) inherited.add(key)
	}
	data.inherited = [...inherited]
	return data
}

export async function importFromPc(): Promise<number | null> {
	const picked = await call('com.coder.profilesets.pickJson', [])
	if (!picked) return null
	let presets: any
	try {
		presets = JSON.parse(picked.text)
	} catch {
		throw new Error('This file is not a valid profile export.')
	}
	if (!Array.isArray(presets)) throw new Error('This file is not a valid profile export.')
	const server = /server/i.test(String(picked.name ?? ''))
	const taken = new Set(sets().map(set => set.id))
	const added: ProfileSet[] = []
	for (const preset of presets) {
		if (!preset || typeof preset.name !== 'string' || !preset.name.trim()) continue
		const data = fromEquicord(preset, server)
		const id = uniqueId(taken)
		await writeData(id, data)
		const time = typeof preset.timestamp === 'number' && !Number.isNaN(preset.timestamp) ? preset.timestamp : Date.now()
		added.push({
			id,
			name: preset.name.trim(),
			scope: server ? 'guild' : 'main',
			guildName: server ? 'Imported' : null,
			createdAt: time,
			updatedAt: time,
			thumb: data.avatar && data.avatar.length <= THUMB_LIMIT ? data.avatar : null,
			bannerThumb: data.banner && data.banner.length <= THUMB_LIMIT ? data.banner : null,
			displayName: data.name,
		})
	}
	if (!added.length) throw new Error('No profiles were found in this file.')
	await saveSets([...sets(), ...added])
	return added.length
}
