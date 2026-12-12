import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { instead } from '@valenced/patcher'
import { real, settings } from './shared'

type Cleanup = (fn: () => unknown) => void

const on = () => settings().themes

export function patchThemes(cleanup: Cleanup) {
	cleanup(
		getModules(real(withProps<any>('isNitroGatedMobileTheme')), (mod: any) => {
			if (typeof mod?.isNitroGatedMobileTheme !== 'function') return
			try {
				cleanup(
					instead(mod, 'isNitroGatedMobileTheme', (args, fn) => {
						const theme = args[0]
						if (
							on() &&
							theme !== null &&
							typeof theme === 'object' &&
							'type' in theme
						)
							return false
						return Reflect.apply(fn, mod, args)
					}),
				)
			} catch {}
		}),
	)

	let themeSettings: { getSetting?: () => any } | undefined
	cleanup(
		getModules(real(withProps<any>('ClientThemeSettings')), (mod: any) => {
			if (typeof mod?.ClientThemeSettings?.getSetting === 'function')
				themeSettings = mod.ClientThemeSettings
		}),
	)

	const picked = () => {
		try {
			const id = themeSettings?.getSetting?.()?.backgroundGradientPresetId
			return typeof id === 'number' ? id : undefined
		} catch {
			return undefined
		}
	}

	const store = (Stores as any).ThemeStore
	if (typeof store?.getSyncedClientTheme === 'function') {
		let cached:
			| { id: number; value: { backgroundGradientPresetId: number } }
			| undefined
		try {
			cleanup(
				instead(store, 'getSyncedClientTheme', (args, fn) => {
					const value = Reflect.apply(fn, store, args)
					if (!on() || value != null || typeof args[0] !== 'string')
						return value
					const id = picked()
					if (id === undefined) return value
					if (!cached || cached.id !== id)
						cached = { id, value: { backgroundGradientPresetId: id } }
					return cached.value
				}),
			)
		} catch {}
	}

	cleanup(
		onFluxEventDispatched(
			'SELECTIVELY_SYNCED_USER_SETTINGS_UPDATE',
			(payload: any) => {
				if (!on()) return payload
				const appearance = payload?.changes?.appearance
				if (!appearance || appearance.shouldSync === false) return payload
				if (
					typeof appearance.settings?.clientThemeSettings
						?.backgroundGradientPresetId !== 'number'
				)
					return payload
				appearance.shouldSync = false
				return payload
			},
		),
	)
}
