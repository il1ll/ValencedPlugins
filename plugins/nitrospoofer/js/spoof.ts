import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { allOf, withProps, withoutProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { settings } from './shared'

type Cleanup = (fn: () => unknown) => void

const NITRO = 2

const FEATURES = {
	appIcons: /AppIcon/,
	themes: /ClientTheme|canUseClientThemes/,
	soundboard: /Soundboard/,
} as const

let bypass = 0

export function withoutSpoof<T>(run: () => T): T {
	bypass++
	try {
		return run()
	} finally {
		bypass--
	}
}

function wanted() {
	if (bypass > 0) return false
	const s = settings()
	const active: RegExp[] = []
	if (s.appIcons) active.push(FEATURES.appIcons)
	if (s.themes) active.push(FEATURES.themes)
	if (s.soundboard) active.push(FEATURES.soundboard)
	if (!active.length) return false
	const stack = new Error().stack ?? ''
	return active.some(pattern => pattern.test(stack))
}

function perkAllowed(perk: unknown) {
	if (bypass > 0) return false
	const name = (perk as { name?: unknown } | null)?.name
	const s = settings()
	if (name === 'appIcons') return s.appIcons
	if (name === 'clientThemes') return s.themes
	if (name === 'soundboardEverywhere') return s.soundboard
	return false
}

function patchPerks(cleanup: Cleanup) {
	cleanup(
		getModules(
			allOf(
				withProps<any>('canUserUse', 'APP_ICONS', 'CLIENT_THEMES'),
				withoutProps<any>('__nitroSpooferProbe__'),
			) as any,
			(mod: any) => {
				if (typeof mod?.canUserUse !== 'function') return
				cleanup(
					instead(mod, 'canUserUse', (args, fn) =>
						perkAllowed(args[0]) ? true : Reflect.apply(fn, undefined, args),
					),
				)
			},
		),
	)
}

export function patchPremium(cleanup: Cleanup) {
	patchPerks(cleanup)
	const store = (Stores as any).UserStore
	if (!store?.getCurrentUser) return
	const patched = new WeakMap<object, () => void>()

	const apply = () => {
		const user = store.getCurrentUser?.()
		if (!user || typeof user !== 'object' || patched.has(user)) return
		const own = Object.getOwnPropertyDescriptor(user, 'premiumType')
		if (own && !own.configurable) return
		let value = own ? (own.get ? own.get.call(user) : own.value) : (user as any).premiumType
		try {
			Object.defineProperty(user, 'premiumType', {
				configurable: true,
				enumerable: own?.enumerable ?? true,
				get() {
					if ((value ?? 0) >= NITRO) return value
					return wanted() ? NITRO : value
				},
				set(next) {
					value = next
				},
			})
		} catch {
			return
		}
		patched.set(user, () => {
			try {
				if (own?.get || own?.set) Object.defineProperty(user, 'premiumType', own)
				else if (own) Object.defineProperty(user, 'premiumType', { configurable: true, enumerable: own.enumerable, writable: true, value })
				else delete (user as any).premiumType
			} catch {}
		})
	}

	apply()
	const listener = () => apply()
	store.addChangeListener?.(listener)
	cleanup(() => {
		store.removeChangeListener?.(listener)
		const user = store.getCurrentUser?.()
		if (user) patched.get(user)?.()
	})
}
