import { Dispatcher } from '@valenced/discord/common/flux'
import { bindSettings, defaults } from './config'
import { watchNavigation } from './discord'
import { primeStatuses, resetEvents, subscriptions } from './events'
import { primePlaces, removalSubscriptions, watchRemovals } from './removals'
import { installSwipe } from './swipe'
import { setToasts } from './toasts'
import { SettingsPage } from './ui/settings'
import type { UserNotifySettings } from './config'

export default plugin<{ jsonStorage: UserNotifySettings }>({
	jsonStorage: {
		load: true,
		default: defaults,
	},
	async start(api) {
		const { cleanup, jsonStorage, logger } = api
		try {
			await jsonStorage.get()
		} catch (error) {
			logger.error('Could not load settings', error)
		}
		bindSettings(() => jsonStorage.cache)
		setToasts(api.toasts ?? api.unscoped?.toasts)
		cleanup(installSwipe())

		watchNavigation(cleanup)
		try {
			primeStatuses()
			primePlaces()
		} catch (error) {
			logger.error('Could not read the current state', error)
		}
		watchRemovals(cleanup)

		for (const [type, handler] of [...subscriptions, ...removalSubscriptions]) {
			const safe = (payload: any) => {
				try {
					handler(payload)
				} catch (error) {
					logger.error(`Failed to handle ${type}`, error)
				}
			}
			Dispatcher.subscribe(type, safe)
			cleanup(() => Dispatcher.unsubscribe(type, safe))
		}

		cleanup(() => {
			resetEvents()
			bindSettings(undefined)
			setToasts(undefined)
		})
	},
	SettingsComponent: SettingsPage,
})
