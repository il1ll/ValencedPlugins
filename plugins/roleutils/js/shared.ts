import { Stores } from '@valenced/discord/flux'
import {
	getModuleWithImportedPath,
	lookupModuleWithImportedPath,
} from '@valenced/discord/utils/modules/finders'
import { allOf, withoutProps } from '@valenced/modules/finders/filters'
import type { JsonStorage } from '@valenced/json-storage'

export type Cleanup = (fn: () => unknown) => void
export type AnyFn = (...args: any[]) => any

export interface Settings {
	memberTap: boolean
	roleLongPress: boolean
}

export const defaults: Settings = {
	memberTap: true,
	roleLongPress: true,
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

export const S = Stores as any

export const real = (filter: any) =>
	allOf(filter, withoutProps<any>('__roleUtilsProbe__')) as any

export function nameOf(type: any): string | undefined {
	return (
		type?.displayName ??
		type?.name ??
		type?.type?.displayName ??
		type?.type?.name ??
		type?.render?.displayName ??
		type?.render?.name
	)
}

const PROFILE_PATH = 'modules/user_profile/native/showUserProfileActionSheet.tsx'

let showProfile: AnyFn | undefined

function profileSheet(): AnyFn | undefined {
	if (showProfile) return showProfile
	try {
		const module = lookupModuleWithImportedPath<any>(PROFILE_PATH)[0]
		if (typeof module?.default === 'function') showProfile = module.default
	} catch {}
	return showProfile
}

export function watchProfileSheet(cleanup: Cleanup) {
	cleanup(
		getModuleWithImportedPath<any>(PROFILE_PATH, module => {
			if (typeof module?.default === 'function') showProfile = module.default
		}),
	)
	cleanup(() => {
		showProfile = undefined
	})
}

export function openProfile(userId: string, guildId?: string) {
	const show = profileSheet()
	if (!show) return
	try {
		show({ userId, guildId })
	} catch {
		showProfile = undefined
	}
}
