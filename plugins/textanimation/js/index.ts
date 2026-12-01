import { callNative, DEFAULTS } from './native'
import { isAndroid, stopUnlessAndroid } from './shared/androidOnly'
import { reportError, setReporter } from './shared/report'
import Settings from './ui/Settings'
import { setCursorSupported, setStorage } from './ui/state'
import type { NativeState, TextAnimationStorage } from './native'

export default plugin<{ jsonStorage: TextAnimationStorage }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	start({ jsonStorage, cleanup, plugin }) {
		if (stopUnlessAndroid(plugin, 'Text Animation')) return
		setReporter(plugin)
		cleanup(() => setReporter(undefined))

		setStorage(jsonStorage)
		callNative('getSettings')
			.then((state: NativeState) => {
				if (!state) return
				const { cursorSupported, ...stored } = state
				setCursorSupported(cursorSupported !== false)
				jsonStorage.set({ ...DEFAULTS, ...stored })
			})
			.catch(error => reportError('[TextAnimation] getSettings failed:', error))
	},
	stop() {
		if (!isAndroid()) return
		callNative('setPreview', [false]).catch(() => {})
	},
	SettingsComponent: Settings,
})
