import { Stores } from '@valenced/discord/flux'
import { settings } from './shared'

type Cleanup = (fn: () => unknown) => void
type AnyFn = (...args: any[]) => any

const lockedIds = new Set<string>()
const cache = new WeakMap<object, unknown>()

export const isBoostLocked = (soundId: string | undefined) =>
	Boolean(soundId && lockedIds.has(soundId))

const enabled = () => {
	const s = settings()
	return s.soundboard && s.boostLocked
}

function isLockedSound(value: any) {
	return (
		value &&
		typeof value === 'object' &&
		typeof value.soundId === 'string' &&
		value.available === false
	)
}

function unlockSound(sound: any) {
	lockedIds.add(sound.soundId)
	let copy = cache.get(sound)
	if (!copy) {
		copy = { ...sound, available: true }
		cache.set(sound, copy)
	}
	return copy
}

function unlockArray(list: any[]) {
	if (!list.some(isLockedSound)) return list
	let copy = cache.get(list) as any[] | undefined
	if (!copy) {
		copy = list.map(item => (isLockedSound(item) ? unlockSound(item) : item))
		cache.set(list, copy)
	}
	return copy
}

function unlockMap(map: Map<unknown, unknown>) {
	let changed = false
	for (const value of map.values())
		if (
			Array.isArray(value) ? value.some(isLockedSound) : isLockedSound(value)
		) {
			changed = true
			break
		}
	if (!changed) return map
	let copy = cache.get(map) as Map<unknown, unknown> | undefined
	if (!copy) {
		copy = new Map()
		for (const [key, value] of map)
			copy.set(
				key,
				Array.isArray(value)
					? unlockArray(value)
					: isLockedSound(value)
						? unlockSound(value)
						: value,
			)
		cache.set(map, copy)
	}
	return copy
}

function unlock(value: unknown) {
	if (!value || typeof value !== 'object') return value
	if (value instanceof Map) return unlockMap(value)
	if (Array.isArray(value)) return unlockArray(value)
	if (isLockedSound(value)) return unlockSound(value)
	return value
}

export function patchBoostLocked(cleanup: Cleanup) {
	const store = (Stores as any).SoundboardStore
	if (!store) return
	const restore: (() => void)[] = []
	let proto = Object.getPrototypeOf(store)
	const seen = new Set<string>()
	while (proto && proto !== Object.prototype) {
		for (const key of Object.getOwnPropertyNames(proto)) {
			if (seen.has(key) || !/^get/.test(key)) continue
			const descriptor = Object.getOwnPropertyDescriptor(proto, key)
			if (!descriptor || typeof descriptor.value !== 'function') continue
			seen.add(key)
			const original = descriptor.value as AnyFn
			const wrapped = function (this: unknown, ...args: unknown[]) {
				const result = Reflect.apply(original, this, args)
				return enabled() ? unlock(result) : result
			}
			try {
				Object.defineProperty(store, key, {
					configurable: true,
					writable: true,
					value: wrapped,
				})
				restore.push(() => {
					try {
						delete store[key]
					} catch {}
				})
			} catch {}
		}
		proto = Object.getPrototypeOf(proto)
	}
	cleanup(() => {
		for (const undo of restore) undo()
		lockedIds.clear()
	})
}
