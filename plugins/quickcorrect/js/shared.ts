import type { JsonStorage } from '@valenced/json-storage'

export interface Settings {
	enabled: boolean
	after: boolean
	before: boolean
	minimum: number
	sendIfNoMatch: boolean
	toast: boolean
}

export const defaults: Settings = {
	enabled: true,
	after: true,
	before: true,
	minimum: 50,
	sendIfNoMatch: true,
	toast: false,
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
