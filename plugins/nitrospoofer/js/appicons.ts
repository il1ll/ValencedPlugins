import { ToastActionCreators } from '@valenced/discord/actions'
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { beforeJSX } from '@valenced/react/jsx-runtime'
import { real, settings } from './shared'

type Cleanup = (fn: () => unknown) => void
type AnyFn = (...args: any[]) => any

const enabled = () => settings().appIcons

const NITRO = 2

let rendering = 0

function scoped(render: AnyFn): AnyFn {
	return function ScopedAppIcons(props: unknown) {
		rendering++
		try {
			return render(props)
		} finally {
			rendering--
		}
	}
}

function patchUser(cleanup: Cleanup) {
	const store = (Stores as any).UserStore
	if (!store?.getCurrentUser) return
	const restore = new WeakMap<object, () => void>()

	const apply = () => {
		const user = store.getCurrentUser?.()
		if (!user || typeof user !== 'object' || restore.has(user)) return
		const own = Object.getOwnPropertyDescriptor(user, 'premiumType')
		if (own && !own.configurable) return
		let value = own
			? own.get
				? own.get.call(user)
				: own.value
			: (user as any).premiumType
		try {
			Object.defineProperty(user, 'premiumType', {
				configurable: true,
				enumerable: own?.enumerable ?? true,
				get() {
					return rendering > 0 && (value ?? 0) < NITRO && enabled()
						? NITRO
						: value
				},
				set(next) {
					value = next
				},
			})
		} catch {
			return
		}
		restore.set(user, () => {
			try {
				if (!own) delete (user as any).premiumType
				else if (own.get || own.set)
					Object.defineProperty(user, 'premiumType', own)
				else Object.defineProperty(user, 'premiumType', { ...own, value })
			} catch {}
		})
	}

	apply()
	store.addChangeListener?.(apply)
	cleanup(() => {
		store.removeChangeListener?.(apply)
		const user = store.getCurrentUser?.()
		if (user) restore.get(user)?.()
	})
}

let setAppIcon: ((id: string) => unknown) | undefined
const premiumIds = new Set<string>()

function toast(text: string, critical = false) {
	ToastActionCreators.open('NITRO_SPOOFER_ICON', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function choose(id: string, fallback: AnyFn, self: unknown, args: unknown[]) {
	if (!enabled() || !premiumIds.has(id) || !setAppIcon)
		return Reflect.apply(fallback, self, args)
	try {
		const result = setAppIcon(id) as any
		if (result && typeof result.then === 'function')
			result.then(undefined, (error: unknown) =>
				toast(
					error instanceof Error ? error.message : 'Could not change the icon.',
					true,
				),
			)
		return result
	} catch (error) {
		toast(
			error instanceof Error ? error.message : 'Could not change the icon.',
			true,
		)
		return undefined
	}
}

export function patchAppIcons(cleanup: Cleanup) {
	cleanup(
		getModules(
			real(withProps<any>('setAppIcon', 'useAppIcons')),
			(mod: any) => {
				if (typeof mod?.setAppIcon === 'function') setAppIcon = mod.setAppIcon
			},
		),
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
			const ScopedRows = scoped(Rows)
			const wrappers = new WeakMap<AnyFn, AnyFn>()
			cleanup(
				beforeJSX(Rows as any, (args: any[]) => {
					const props = args[1]
					const select = props?.onSelect
					if (typeof select !== 'function')
						return [ScopedRows, ...args.slice(1)] as any
					let wrapped = wrappers.get(select)
					if (!wrapped) {
						wrapped = function (this: unknown, ...inner: unknown[]) {
							const id = inner[0]
							if (typeof id !== 'string')
								return Reflect.apply(select, this, inner)
							return choose(id, select, this, inner)
						}
						wrappers.set(select, wrapped)
					}
					return [
						ScopedRows,
						{ ...props, onSelect: wrapped },
						...args.slice(2),
					] as any
				}),
			)
		}),
	)

	cleanup(
		getModules(real(withProps<any>('type', 'compare')), (memo: any) => {
			if (
				memo?.type?.name !== 'UserSettingsAppIcons' ||
				typeof memo.type !== 'function'
			)
				return
			const ScopedScreen = scoped(memo.type)
			cleanup(
				beforeJSX(
					memo,
					(args: any[]) => [ScopedScreen, ...args.slice(1)] as any,
				),
			)
		}),
	)

	patchUser(cleanup)

	cleanup(() => {
		setAppIcon = undefined
		premiumIds.clear()
	})
}
