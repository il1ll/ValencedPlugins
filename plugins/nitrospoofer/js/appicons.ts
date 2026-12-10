import { ToastActionCreators } from '@valenced/discord/actions'
import { getModules } from '@valenced/modules/finders'
import {
	allOf,
	withName,
	withProps,
	withoutProps,
} from '@valenced/modules/finders/filters'
import { getInitializedModuleExports } from '@valenced/modules/metro'
import { beforeJSX } from '@valenced/react/jsx-runtime'
import { settings } from './shared'

type Cleanup = (fn: () => unknown) => void
type AnyFn = (...args: any[]) => any

const PROBE = '__nitroSpooferProbe__'

export const real = (filter: any) => allOf(filter, withoutProps<any>(PROBE)) as any

const enabled = () => settings().appIcons

let setAppIcon: ((id: string) => unknown) | undefined
const premiumIds = new Set<string>()

function toast(text: string, critical = false) {
	ToastActionCreators.open('NITRO_SPOOFER_ICON', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function unlockPremiumCheck(id: number, cleanup: Cleanup) {
	const namespace = getInitializedModuleExports(id) as { default?: any } | undefined
	const original = namespace?.default
	if (!namespace || !original || typeof original.canUsePremiumAppIcons !== 'function') return
	const check = original.canUsePremiumAppIcons as AnyFn
	const copy = {
		...original,
		canUsePremiumAppIcons(this: unknown, ...args: unknown[]) {
			return enabled() ? true : Reflect.apply(check, this, args)
		},
	}
	try {
		namespace.default = copy
	} catch {
		return
	}
	cleanup(() => {
		if (namespace.default === copy) namespace.default = original
	})
}

function choose(id: string, fallback: AnyFn, self: unknown, args: unknown[]) {
	if (!enabled() || !premiumIds.has(id) || !setAppIcon)
		return Reflect.apply(fallback, self, args)
	try {
		const result = setAppIcon(id) as any
		if (result && typeof result.then === 'function')
			result.then(undefined, (error: unknown) =>
				toast(error instanceof Error ? error.message : 'Could not change the icon.', true),
			)
		return result
	} catch (error) {
		toast(error instanceof Error ? error.message : 'Could not change the icon.', true)
		return undefined
	}
}

export function patchAppIcons(cleanup: Cleanup) {
	cleanup(
		getModules(
			real(withProps<any>('canUsePremiumAppIcons', 'canUseSoundboardEverywhere')),
			(_: unknown, id: number) => unlockPremiumCheck(id, cleanup),
		),
	)

	cleanup(
		getModules(real(withProps<any>('setAppIcon', 'useAppIcons')), (mod: any) => {
			if (typeof mod?.setAppIcon === 'function') setAppIcon = mod.setAppIcon
		}),
	)

	cleanup(
		getModules(
			real(withProps<any>('PremiumAppIconIds', 'FreemiumAppIconIds')),
			(mod: any) => {
				for (const group of ['PremiumAppIconIds', 'LimitedTimeAppIconIds']) {
					const ids = mod?.[group]
					if (ids && typeof ids === 'object')
						for (const value of Object.values(ids))
							if (typeof value === 'string') premiumIds.add(value)
				}
			},
		),
	)

	cleanup(
		getModules(real(withName<AnyFn>('AppIconRows')), (Rows: AnyFn) => {
			if (typeof Rows !== 'function') return
			const wrappers = new WeakMap<AnyFn, AnyFn>()
			cleanup(
				beforeJSX(Rows as any, (args: any[]) => {
					const props = args[1]
					const select = props?.onSelect
					if (typeof select !== 'function') return args as any
					let wrapped = wrappers.get(select)
					if (!wrapped) {
						wrapped = function (this: unknown, ...inner: unknown[]) {
							const id = inner[0]
							if (typeof id !== 'string') return Reflect.apply(select, this, inner)
							return choose(id, select, this, inner)
						}
						wrappers.set(select, wrapped)
					}
					return [args[0], { ...props, onSelect: wrapped }, ...args.slice(2)] as any
				}),
			)
		}),
	)

	cleanup(() => {
		setAppIcon = undefined
		premiumIds.clear()
	})
}
