import { Dispatcher } from '@valenced/discord/common/flux'
import { onFluxEventDispatched, Stores } from '@valenced/discord/flux'
import { save, settings } from './shared'

type Cleanup = (fn: () => unknown) => void

const S = Stores as any

function presetOf(appearance: any): number | null {
	const value = appearance?.clientThemeSettings?.backgroundGradientPresetId?.value
	return typeof value === 'number' ? value : null
}

function withPreset(appearance: any, preset: number) {
	return {
		...appearance,
		clientThemeSettings: {
			...(appearance?.clientThemeSettings ?? {}),
			backgroundGradientPresetId: { value: preset },
		},
	}
}

function currentBackground(): number | null {
	const value = S.ClientThemesBackgroundStore?.getState?.()?.gradientPresetId
	return typeof value === 'number' ? value : null
}

function dispatch(payload: Record<string, unknown>) {
	try {
		void (Dispatcher as any).dispatch(payload)
	} catch {}
}

function syncBackground(preset: number) {
	setTimeout(() => {
		if (currentBackground() !== preset)
			dispatch({ type: 'UPDATE_BACKGROUND_GRADIENT_PRESET', presetId: preset })
	}, 0)
}

function restore() {
	const s = settings()
	const preset = s.savedGradient
	if (!s.themes || preset === null) return
	const appearance = S.UserSettingsProtoStore?.settings?.appearance
	if (!appearance) return
	if (presetOf(appearance) !== preset)
		dispatch({
			type: 'USER_SETTINGS_PROTO_UPDATE',
			settings: { type: 1, proto: { appearance: withPreset(appearance, preset) } },
			partial: true,
			local: false,
		})
	syncBackground(preset)
}

export function patchThemes(cleanup: Cleanup) {
	cleanup(
		onFluxEventDispatched('USER_SETTINGS_PROTO_UPDATE', (payload: any) => {
			const appearance = payload?.settings?.proto?.appearance
			if (!appearance) return payload
			if (payload.local) {
				const preset = presetOf(appearance)
				if (preset !== settings().savedGradient) save({ savedGradient: preset })
				return payload
			}
			const s = settings()
			const preset = s.savedGradient
			if (!s.themes || preset === null || presetOf(appearance) === preset) return payload
			payload.settings.proto.appearance = withPreset(appearance, preset)
			syncBackground(preset)
			return payload
		}),
	)

	cleanup(
		onFluxEventDispatched('POST_CONNECTION_OPEN', (payload: any) => {
			setTimeout(restore, 500)
			return payload
		}),
	)

	setTimeout(restore, 0)
}
