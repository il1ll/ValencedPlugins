import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { getInitializedModuleExports } from '@valenced/modules/metro'
import { instead } from '@valenced/patcher'
import { real, settings } from './shared'

type Cleanup = (fn: () => unknown) => void
type AnyFn = (...args: any[]) => any

let bypass = 0

export function withoutSpoof<T>(run: () => T): T {
	bypass++
	try {
		return run()
	} finally {
		bypass--
	}
}

function perkAllowed(mod: any, perk: unknown) {
	if (bypass > 0 || perk == null) return false
	const name =
		typeof perk === 'object' ? (perk as { name?: unknown }).name : undefined
	const s = settings()
	if (perk === mod.APP_ICONS || name === 'appIcons') return s.appIcons
	if (perk === mod.CLIENT_THEMES || name === 'clientThemes') return s.themes
	if (perk === mod.SOUNDBOARD_EVERYWHERE || name === 'soundboardEverywhere')
		return s.soundboard
	return false
}

function patchPerks(cleanup: Cleanup) {
	cleanup(
		getModules(
			real(withProps<any>('canUserUse', 'APP_ICONS', 'CLIENT_THEMES')),
			(mod: any) => {
				if (typeof mod?.canUserUse !== 'function') return
				try {
					cleanup(
						instead(mod, 'canUserUse', (args, fn) =>
							perkAllowed(mod, args[0]) ? true : Reflect.apply(fn, mod, args),
						),
					)
				} catch {}
			},
		),
	)
}

const CHECKS: Array<[string, () => boolean]> = [
	['canUsePremiumAppIcons', () => settings().appIcons],
	['canUseClientThemes', () => settings().themes],
]

function override(target: any, key: string, patched: AnyFn, cleanup: Cleanup) {
	const descriptor = Object.getOwnPropertyDescriptor(target, key)
	try {
		if (!descriptor || descriptor.writable) {
			target[key] = patched
			if (target[key] !== patched) return false
			cleanup(() => {
				if (target[key] === patched) {
					if (descriptor) Object.defineProperty(target, key, descriptor)
					else delete target[key]
				}
			})
			return true
		}
		if (descriptor.configurable) {
			Object.defineProperty(target, key, {
				configurable: true,
				enumerable: descriptor.enumerable,
				writable: true,
				value: patched,
			})
			cleanup(() => Object.defineProperty(target, key, descriptor))
			return true
		}
	} catch {}
	return false
}

function patchPremiumChecks(found: any, id: number, cleanup: Cleanup) {
	const namespace = getInitializedModuleExports(id) as
		| { default?: any }
		| undefined
	const target = namespace?.default?.canUsePremiumAppIcons
		? namespace.default
		: found
	if (!target || typeof target !== 'object') return
	const fallback: Record<string, AnyFn> = {}
	for (const [key, on] of CHECKS) {
		const original = target[key]
		if (typeof original !== 'function') continue
		const patched = function (this: unknown, ...args: unknown[]) {
			return bypass === 0 && on() ? true : Reflect.apply(original, this, args)
		}
		if (!override(target, key, patched, cleanup)) fallback[key] = patched
	}
	if (
		!namespace ||
		!Object.keys(fallback).length ||
		namespace.default !== target
	)
		return
	const copy = { ...target, ...fallback }
	try {
		namespace.default = copy
		cleanup(() => {
			if (namespace.default === copy) namespace.default = target
		})
	} catch {}
}

export function patchPremium(cleanup: Cleanup) {
	patchPerks(cleanup)
	cleanup(
		getModules(
			real(withProps<any>('canUsePremiumAppIcons', 'canUseClientThemes')),
			(found: unknown, id: number) => patchPremiumChecks(found, id, cleanup),
		),
	)
}
