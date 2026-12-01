import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { getStore } from '@valenced/discord/flux'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { callNativeMethod } from '@valenced/modules/native'
import { afterJSX } from '@valenced/react/jsx-runtime'
import { createElement, Fragment, useEffect, useState } from 'react'
import { AppState, ScrollView } from 'react-native'
import type { JsonStorage } from '@valenced/json-storage'
import type { ComponentType, ReactElement } from 'react'

interface ChangeStore {
	addChangeListener(listener: () => void): void
	removeChangeListener(listener: () => void): void
}

interface VoiceChannelStore extends ChangeStore {
	getVoiceChannelId(): string | null | undefined
}

interface MediaEngineStore extends ChangeStore {
	isSelfMute(): boolean
	isSelfDeaf(): boolean
}

interface BubbleSettings {
	enabled: boolean
	mute: boolean
	deafen: boolean
}

const defaults: BubbleSettings = { enabled: true, mute: true, deafen: false }

let running = false
let storage: JsonStorage<BubbleSettings> | undefined

const setting = <K extends keyof BubbleSettings>(key: K): BubbleSettings[K] =>
	storage?.cache?.[key] ?? defaults[key]
let voiceStore: VoiceChannelStore | undefined
let rtcStore: { getChannelId?(): string | null | undefined } | undefined
let mediaStore: MediaEngineStore | undefined
let lastState = ''

function runAudioAction(name: 'toggleSelfMute' | 'toggleSelfDeaf') {
	const [AudioActions] = lookupModule(withProps<any>(name))
	if (typeof AudioActions?.[name] !== 'function') return
	try {
		AudioActions[name]()
	} catch {
		AudioActions[name]({ context: 'default' })
	}
}

function sendState() {
	if (!running) return
	const inCall = !!(
		voiceStore?.getVoiceChannelId() ?? rtcStore?.getChannelId?.()
	)
	const deafened = !!mediaStore?.isSelfDeaf()
	const muted = !!(mediaStore?.isSelfMute() || deafened)
	const enabled = setting('enabled')
	const showDeafen = setting('deafen')
	const showMute = setting('mute') || !showDeafen
	const key = `${inCall}:${muted}:${deafened}:${enabled}:${showMute}:${showDeafen}`
	if (key === lastState) return
	lastState = key
	callNativeMethod('com.coder.mutebubble.setState', [
		inCall,
		muted,
		deafened,
		enabled,
		showMute,
		showDeafen,
	]).catch(() => {
		lastState = ''
	})
}

async function listenForTaps() {
	while (running) {
		let action: string | null = 'none'
		try {
			action = await callNativeMethod('com.coder.mutebubble.nextAction', [])
		} catch {
			await new Promise(resolve => setTimeout(resolve, 2000))
			continue
		}
		if (!running || action === 'stop') return
		if (action === 'toggleMute' || action === 'toggleDeafen') {
			runAudioAction(
				action === 'toggleMute' ? 'toggleSelfMute' : 'toggleSelfDeaf',
			)
			lastState = ''
			setTimeout(sendState, 300)
		}
	}
}

function EnableBubbleRow({
	store,
	Row,
}: {
	store: JsonStorage<BubbleSettings>
	Row: ComponentType<any>
}) {
	const enabled = store.use()?.enabled ?? defaults.enabled

	return (
		<Row
			label="Enable Bubble"
			subLabel="Show floating call buttons when you leave Discord during a call"
			icon={<TableRowAssetIcon name="MicrophoneIcon" />}
			value={enabled}
			onValueChange={(value: boolean) => {
				void store.set({ enabled: value }).then(sendState)
			}}
		/>
	)
}

function BubbleChoiceRows({
	store,
	Row,
}: {
	store: JsonStorage<BubbleSettings>
	Row: ComponentType<any>
}) {
	const current = { ...defaults, ...store.use() }
	const mute = current.mute || !current.deafen
	const deafen = current.deafen
	const update = (patch: Partial<BubbleSettings>) => {
		void store.set(patch).then(sendState)
	}

	return (
		<>
			<Row
				label="Mute Bubble"
				subLabel={
					mute && !deafen
						? 'Turn on the deafen bubble to hide this one'
						: 'A floating button to mute and unmute'
				}
				icon={<TableRowAssetIcon name="MicrophoneIcon" />}
				value={mute}
				disabled={mute && !deafen}
				onValueChange={(value: boolean) => {
					if (!value && !deafen) return
					update({ mute: value })
				}}
			/>
			<Row
				label="Deafen Bubble"
				subLabel={
					deafen && !mute
						? 'Turn on the mute bubble to hide this one'
						: 'A floating button to deafen and undeafen'
				}
				icon={<TableRowAssetIcon name="HeadphonesIcon" />}
				value={deafen}
				disabled={deafen && !mute}
				onValueChange={(value: boolean) => {
					if (!value && !mute) return
					update(value ? { deafen: true } : { deafen: false, mute: true })
				}}
			/>
		</>
	)
}

const isAudioOutputRow = (element: ReactElement<any>) =>
	typeof element?.props?.label === 'string' &&
	element.props.label.trim().toLowerCase() === 'change audio output'

function SettingsPage() {
	const { TableRowGroup, TableRow } = Design
	const [allowed, setAllowed] = useState<boolean | null>(null)

	const check = () =>
		callNativeMethod('com.coder.mutebubble.canDrawOverlays', [])
			.then(value => setAllowed(value === true))
			.catch(() => setAllowed(false))

	useEffect(() => {
		check()
		const subscription = AppState.addEventListener('change', state => {
			if (state === 'active') check()
		})
		return () => subscription.remove()
	}, [])

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 38 }}
		>
			<Page>
				{storage && (
					<TableRowGroup
						title="Bubble"
						description="At least one of the mute and deafen bubbles stays on."
					>
						<EnableBubbleRow store={storage} Row={Design.TableSwitchRow} />
						<BubbleChoiceRows store={storage} Row={Design.TableSwitchRow} />
					</TableRowGroup>
				)}
				<TableRowGroup
					title="Display Over Other Apps"
					description="The mute bubble needs this permission to float over other apps."
				>
					<TableRow
						label={
							allowed === null
								? 'Checking...'
								: allowed
									? 'Permission allowed'
									: 'Permission not allowed'
						}
						subLabel={
							allowed
								? 'The bubble will show when you leave Discord during a call.'
								: 'Tap below to allow Discord to display over other apps.'
						}
						icon={
							<TableRowAssetIcon
								name={allowed ? 'CircleCheckIcon' : 'CircleErrorIcon'}
							/>
						}
					/>
					<TableRow
						label="Open Permission Settings"
						arrow
						onPress={() =>
							void callNativeMethod(
								'com.coder.mutebubble.openOverlaySettings',
								[],
							).catch(() => {})
						}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}

declare module '@valenced/modules/native' {
	export interface NativeMethods {
		'com.coder.mutebubble.setState': [
			args: [
				inCall: boolean,
				muted: boolean,
				deafened: boolean,
				enabled: boolean,
				showMute: boolean,
				showDeafen: boolean,
			],
			returnValue: boolean,
		]
		'com.coder.mutebubble.nextAction': [args: [], returnValue: string]
		'com.coder.mutebubble.canDrawOverlays': [args: [], returnValue: boolean]
		'com.coder.mutebubble.openOverlaySettings': [args: [], returnValue: boolean]
	}
}

export default plugin<{ jsonStorage: BubbleSettings }>({
	jsonStorage: {
		load: true,
		default: defaults,
	},
	start({ cleanup, jsonStorage }) {
		running = true
		lastState = ''
		storage = jsonStorage
		cleanup(jsonStorage.subscribe(() => sendState()))

		const SwitchRow = Design.TableSwitchRow as ComponentType<any>
		const rowTypes = new Set(
			[Design.TableRow, Design.ActionSheetRow].filter(Boolean),
		)
		for (const Row of rowTypes)
			cleanup(
				afterJSX(Row as ComponentType<any>, element => {
					if (!isAudioOutputRow(element as ReactElement<any>)) return element
					return createElement(
						Fragment,
						{ key: (element as ReactElement).key ?? 'mute-bubble' },
						createElement(EnableBubbleRow, {
							store: jsonStorage,
							Row: SwitchRow,
						}),
						element,
					)
				}),
			)

		cleanup(
			getStore<VoiceChannelStore>('SelectedChannelStore', store => {
				voiceStore = store
				store.addChangeListener(sendState)
				cleanup(() => store.removeChangeListener(sendState))
				sendState()
			}),
			getStore<ChangeStore & { getChannelId(): string | null }>(
				'RTCConnectionStore',
				store => {
					rtcStore = store
					store.addChangeListener(sendState)
					cleanup(() => store.removeChangeListener(sendState))
					sendState()
				},
			),
			getStore<MediaEngineStore>('MediaEngineStore', store => {
				mediaStore = store
				store.addChangeListener(sendState)
				cleanup(() => store.removeChangeListener(sendState))
				sendState()
			}),
		)

		void listenForTaps()

		cleanup(() => {
			running = false
			voiceStore = undefined
			rtcStore = undefined
			mediaStore = undefined
			storage = undefined
			callNativeMethod('com.coder.mutebubble.setState', [
				false,
				false,
				false,
				false,
				true,
				false,
			]).catch(() => {})
		})
	},
	SettingsComponent: SettingsPage,
})
