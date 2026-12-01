import { callNative, DEFAULTS } from '../native'
import { reportError } from '../shared/report'
import type { JsonStorage } from '@valenced/json-storage'
import type { NativeState, TextAnimationStorage } from '../native'

let storage: JsonStorage<TextAnimationStorage> | undefined

export function setStorage(handle: JsonStorage<TextAnimationStorage>) {
	storage = handle
}

export function useSettings(): TextAnimationStorage {
	return { ...DEFAULTS, ...(storage?.use() ?? {}) }
}

let cursorSupported = true

export function setCursorSupported(value: boolean) {
	cursorSupported = value
}

export function isCursorSupported() {
	return cursorSupported
}

export function applyPreset(
	values: TextAnimationStorage,
	current: TextAnimationStorage,
) {
	const next: TextAnimationStorage = {
		...DEFAULTS,
		...values,
		enabled: current.enabled ?? true,
		everywhere: current.everywhere ?? false,
	}
	storage?.set(next, true)
	callNative('resetSettings', [next]).catch(error =>
		reportError('[TextAnimation] resetSettings failed:', error),
	)
}

export function update(patch: Partial<TextAnimationStorage>) {
	storage?.set(patch)
	callNative('setSettings', [patch])
		.then((state: NativeState) => {
			if (state && typeof state.cursorSupported === 'boolean')
				cursorSupported = state.cursorSupported
		})
		.catch(error => reportError('[TextAnimation] setSettings failed:', error))
}
