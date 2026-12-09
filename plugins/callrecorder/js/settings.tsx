import { getAssetIdByName } from '@valenced/assets'
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	AlertActionCreators,
	ToastActionCreators,
} from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { useCallback, useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import {
	call,
	describeCall,
	formatDate,
	formatSize,
	formatTime,
	listeners,
	openChannel,
	openProfile,
} from './shared'
import type { CallKind, PlayerState, Recording } from './shared'

const D: any = Design

const DELETE_KEY = 'CALL_RECORDER_DELETE'
const MISSING_KEY = 'CALL_RECORDER_MISSING'

function toast(text: string, critical = false) {
	ToastActionCreators.open('CALL_RECORDER', {
		text,
		variant: critical ? 'critical' : 'success',
	} as any)
}

function PlayerBar({
	id,
	file,
	duration,
	player,
	refresh,
}: {
	id: string
	file: string
	duration: number
	player: PlayerState
	refresh: () => void
}) {
	const { IconButton, Slider, Text } = D
	const key = `${id}/${file}`
	const active = player.key === key
	const playing = active && !!player.playing
	const total = active && player.duration ? player.duration : duration
	const position = active ? (player.position ?? 0) : 0
	const [dragging, setDragging] = useState<number | null>(null)
	const shown = dragging ?? position

	const toggle = async () => {
		try {
			if (playing) await call('pause')
			else await call('play', [id, file])
		} catch {
			toast('Could not play recording', true)
		}
		refresh()
	}

	const seek = async (value: number) => {
		setDragging(null)
		try {
			if (!active) await call('play', [id, file])
			await call('seek', [Math.round(value)])
		} catch {}
		refresh()
	}

	return (
		<View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
			<IconButton
				accessibilityLabel={playing ? 'Pause' : 'Play'}
				icon={getAssetIdByName(playing ? 'PauseIcon' : 'PlayIcon')}
				variant={playing ? 'primary' : 'secondary'}
				size="sm"
				onPress={() => void toggle()}
			/>
			<View style={{ flex: 1, gap: 2 }}>
				<Slider
					value={Math.min(shown, total)}
					minimumValue={0}
					maximumValue={Math.max(1, total)}
					step={100}
					onValueChange={(value: number) => setDragging(value)}
					onSlidingComplete={(value: number) => void seek(value)}
				/>
				<View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
					<Text variant="text-xs/medium" color="text-muted">
						{formatTime(shown)}
					</Text>
					<Text variant="text-xs/medium" color="text-muted">
						{formatTime(total)}
					</Text>
				</View>
			</View>
		</View>
	)
}

function exportFile(id: string, file: string, label: string) {
	call<string>('export', [id, file, label])
		.then(path => toast(`Saved to ${path}`))
		.catch(() => toast('Could not save to device', true))
}

function confirmDelete(item: Recording, title: string, onDone: () => void) {
	const { AlertModal, Button, Stack } = D
	const close = () => AlertActionCreators.dismissAlert(DELETE_KEY)
	const remove = async () => {
		close()
		try {
			const freed = await call<number>('remove', [item.id])
			toast(`Deleted, freed ${formatSize(freed || item.size)}`)
		} catch {
			toast('Could not delete recording', true)
		}
		onDone()
	}
	AlertActionCreators.openAlert(
		DELETE_KEY,
		<AlertModal
			title="Delete Recording?"
			content={`"${title}" will be deleted permanently and its ${formatSize(item.size)} freed.`}
			actions={
				<Stack spacing={8}>
					<Button
						text="Delete"
						variant="destructive"
						onPress={() => void remove()}
					/>
					<Button text="Cancel" variant="secondary" onPress={close} />
				</Stack>
			}
		/>,
	)
}

function showMissing(kind: CallKind) {
	const { AlertModal, Button } = D
	const close = () => AlertActionCreators.dismissAlert(MISSING_KEY)
	AlertActionCreators.openAlert(
		MISSING_KEY,
		<AlertModal
			title={kind === 'group' ? 'Group Not Found' : 'Channel Not Found'}
			content={
				kind === 'group'
					? "This group doesn't exist anymore or you're no longer in it."
					: "This channel doesn't exist anymore or you can't access it."
			}
			actions={<Button text="OK" variant="primary" onPress={close} />}
		/>,
	)
}

function CallAvatar({ kind, icon }: { kind?: CallKind; icon?: string }) {
	const [failed, setFailed] = useState(false)
	const size = 44
	const radius = kind === 'guild' ? 14 : size / 2
	if (icon && !failed)
		return (
			<Image
				source={{ uri: icon }}
				onError={() => setFailed(true)}
				style={{ width: size, height: size, borderRadius: radius }}
			/>
		)
	const asset =
		kind === 'guild'
			? 'GlobeEarthIcon'
			: kind === 'group'
				? 'GroupIcon'
				: kind === 'dm'
					? 'UserIcon'
					: 'MicrophoneIcon'
	return (
		<View
			style={{
				width: size,
				height: size,
				borderRadius: radius,
				backgroundColor: 'rgba(128, 132, 142, 0.24)',
				alignItems: 'center',
				justifyContent: 'center',
			}}
		>
			<Image
				source={getAssetIdByName(asset)}
				style={{ width: 22, height: 22, tintColor: '#B5BAC1' }}
			/>
		</View>
	)
}

function open(item: Recording) {
	if (item.kind === 'dm' && item.userId) {
		if (!openProfile(item.userId)) toast('Could not open profile', true)
		return
	}
	if (!item.channelId || !item.kind) return
	if (!openChannel(item.channelId)) showMissing(item.kind)
}

function RecordingItem({
	item,
	player,
	refresh,
	reload,
}: {
	item: Recording
	player: PlayerState
	refresh: () => void
	reload: () => void
}) {
	const { Text, Button } = D
	const live = item.channelId ? describeCall(item.channelId) : null
	const kind = live?.kind ?? item.kind
	const title = live?.title ?? item.title
	const subtitle = live?.subtitle ?? item.subtitle
	const icon = live?.icon ?? item.icon
	const linked = !!kind && !!(item.channelId || item.userId)

	return (
		<View style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>
			<Pressable
				disabled={!linked}
				onPress={() => open(item)}
				style={({ pressed }) => ({
					flexDirection: 'row',
					alignItems: 'center',
					gap: 12,
					opacity: pressed ? 0.6 : 1,
				})}
			>
				<CallAvatar kind={kind} icon={icon} />
				<View style={{ flex: 1, gap: 2 }}>
					<Text
						variant="text-md/semibold"
						color="text-default"
						numberOfLines={1}
					>
						{title}
					</Text>
					<Text variant="text-sm/medium" color="text-muted" numberOfLines={1}>
						{[subtitle, formatDate(item.startedAt)].filter(Boolean).join(' • ')}
					</Text>
				</View>
				<Text variant="text-sm/medium" color="text-muted">
					{formatSize(item.size)}
				</Text>
			</Pressable>
			<PlayerBar
				id={item.id}
				file={item.file}
				duration={item.duration}
				player={player}
				refresh={refresh}
			/>
			<View style={{ flexDirection: 'row', gap: 8 }}>
				<View style={{ flex: 1 }}>
					<Button
						text="Save"
						variant="secondary"
						size="md"
						icon={getAssetIdByName('DownloadIcon')}
						onPress={() => exportFile(item.id, item.file, title)}
					/>
				</View>
				<View style={{ flex: 1 }}>
					<Button
						text="Delete"
						variant="secondary"
						size="md"
						icon={getAssetIdByName('TrashIcon')}
						onPress={() => confirmDelete(item, title, reload)}
					/>
				</View>
			</View>
		</View>
	)
}

export default function SettingsPage() {
	const { TableRowGroup, TableRow } = D
	const [items, setItems] = useState<Recording[] | null>(null)
	const [player, setPlayer] = useState<PlayerState>({ key: null })

	const reload = useCallback(() => {
		call<string>('list')
			.then(raw => setItems(JSON.parse(raw) as Recording[]))
			.catch(() => setItems([]))
	}, [])

	const refresh = useCallback(() => {
		call<string>('player')
			.then(raw => setPlayer(JSON.parse(raw) as PlayerState))
			.catch(() => {})
	}, [])

	useEffect(() => {
		reload()
		listeners.add(reload)
		return () => {
			listeners.delete(reload)
		}
	}, [reload])

	useEffect(() => {
		refresh()
		const timer = setInterval(refresh, 250)
		return () => {
			clearInterval(timer)
			call('release').catch(() => {})
		}
	}, [refresh])

	const total = (items ?? []).reduce((sum, item) => sum + (item.size || 0), 0)

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 38 }}
		>
			<Page>
				<TableRowGroup
					title="Recordings"
					description={
						items?.length
							? `${items.length} recording${items.length === 1 ? '' : 's'} • ${formatSize(total)}`
							: 'Tap the floating button during a call to start or stop recording.'
					}
				>
					{items === null ? (
						<TableRow label="Loading..." />
					) : items.length === 0 ? (
						<TableRow
							label="No recordings yet"
							subLabel="Join a call and tap the floating button."
							icon={<TableRowAssetIcon name="MicrophoneIcon" />}
						/>
					) : (
						items.map(item => (
							<RecordingItem
								key={item.id}
								item={item}
								player={player}
								refresh={refresh}
								reload={reload}
							/>
						))
					)}
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}
