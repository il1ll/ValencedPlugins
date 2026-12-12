import { ToastActionCreators } from '@valenced/discord/actions'
import { Dispatcher } from '@valenced/discord/common/flux'
import { Stores } from '@valenced/discord/flux'
import { callNativeMethod } from '@valenced/modules/native'
import type { JsonStorage } from '@valenced/json-storage'

export const S = Stores as any

export type Scope = 'main' | 'guild'

export interface ProfileSet {
	id: string
	name: string
	scope: Scope
	guildName: string | null
	createdAt: number
	updatedAt: number
	thumb: string | null
	bannerThumb: string | null
	displayName?: string | null
}

export interface ProfileData {
	avatar: string | null
	banner: string | null
	name: string | null
	pronouns: string | null
	bio: string | null
	themeColors: number[] | null
	accentColor: number | null
	displayNameStyles: { fontId: number; effectId: number; colors: number[] } | null
	avatarDecoration: Record<string, unknown> | null
	profileEffect: Record<string, unknown> | null
	profileFrame: Record<string, unknown> | null
	nameplate: Record<string, unknown> | null
	primaryGuildId: string | null
	badgeOrder: string[] | null
	inherited?: string[]
}

export interface Settings {
	sets: ProfileSet[]
}

export const defaults: Settings = { sets: [] }

let storage: JsonStorage<Settings> | undefined

export function bindStorage(value: JsonStorage<Settings> | undefined) {
	storage = value
}

export const sets = (): ProfileSet[] => storage?.cache?.sets ?? []

export const useSets = (): ProfileSet[] => storage?.use()?.sets ?? []

export const saveSets = (next: ProfileSet[]) => storage?.set({ sets: next })

const call = callNativeMethod as unknown as (name: string, args: unknown[]) => Promise<any>

let root: string | undefined

async function folder() {
	if (!root) {
		const constants = await call('valenced.fs.getConstants', [])
		root = `${constants.files}/com.coder.profilesets`
	}
	return root
}

export async function writeData(id: string, data: ProfileData) {
	await call('valenced.fs.write', [`${await folder()}/${id}.json`, JSON.stringify(data)])
}

export async function readData(id: string): Promise<ProfileData> {
	return JSON.parse(await call('valenced.fs.read', [`${await folder()}/${id}.json`]))
}

export async function deleteData(id: string) {
	try {
		await call('valenced.fs.delete', [`${await folder()}/${id}.json`])
	} catch {}
}

export function dispatch(payload: Record<string, unknown>) {
	void (Dispatcher as any).dispatch(payload)
}

export function toast(text: string, critical = false) {
	ToastActionCreators.open('PROFILE_SETS', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

export function newId() {
	return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export const INHERITABLE = [
	'avatar',
	'banner',
	'name',
	'pronouns',
	'bio',
	'themeColors',
	'accentColor',
	'displayNameStyles',
	'avatarDecoration',
	'profileEffect',
	'profileFrame',
	'nameplate',
] as const

export function selectedGuild(): string | undefined {
	const id = S.UserProfileSettingsStore?.selectedGuildId
	return typeof id === 'string' && id ? id : undefined
}
