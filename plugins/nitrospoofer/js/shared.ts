import { allOf, withoutProps } from '@valenced/modules/finders/filters'
import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	soundboard: boolean
	appIcons: boolean
	themes: boolean
	boostLocked: boolean
	volume: number
	hearSelf: boolean
}

export const defaults: Settings = {
	soundboard: true,
	appIcons: true,
	themes: true,
	boostLocked: true,
	volume: 100,
	hearSelf: true,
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

const PROBE = '__nitroSpooferProbe__'

export const real = (filter: any) =>
	allOf(filter, withoutProps<any>(PROBE)) as any
