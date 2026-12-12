import { getAssetIdByName } from '@valenced/assets'
import { Design } from '@valenced/discord/design'
import { RootNavigationRef } from '@valenced/discord/modules/main_tabs_v2'
import { getModules } from '@valenced/modules/finders'
import { allOf, withProps, withoutProps } from '@valenced/modules/finders/filters'
import { afterJSX } from '@valenced/react/jsx-runtime'
import { createElement } from 'react'
import { View as RNView } from 'react-native'
import { bindStorage, defaults } from './shared'
import SettingsPage from './settings'
import { openSets } from './sheet'
import type { Settings } from './shared'

const D: any = Design
const ROUTE = 'Profile Customization'

const real = (filter: any) => allOf(filter, withoutProps<any>('__profileSetsProbe__')) as any

function onEditScreen() {
	try {
		const ref: any = RootNavigationRef.getRootNavigationRef()
		return ref?.getCurrentRoute?.()?.name === ROUTE
	} catch {
		return false
	}
}

function SetsButton() {
	return (
		<D.IconButton
			icon={getAssetIdByName('UserSquareIcon') ?? getAssetIdByName('UserIcon')}
			variant="tertiary"
			size="sm"
			accessibilityLabel="Profile Sets"
			onPress={() => openSets()}
		/>
	)
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		cleanup(() => bindStorage(undefined))

		cleanup(
			getModules(real(withProps<any>('HeaderActionButton')), (mod: any) => {
				const Button = mod?.HeaderActionButton
				if (!Button) return
				cleanup(
					afterJSX(Button, (element: any) => {
						if (typeof element?.props?.text !== 'string' || !onEditScreen()) return element
						return createElement(
							RNView,
							{ style: { flexDirection: 'row', alignItems: 'center', gap: 4 } },
							createElement(SetsButton),
							element,
						)
					}),
				)
			}),
		)
	},
	SettingsComponent: SettingsPage,
})
