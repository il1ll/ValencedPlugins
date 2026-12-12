import { getAssetIdByName } from '@valenced/assets'
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useEffect, useState } from 'react'
import { Image, Pressable, ScrollView, View } from 'react-native'
import {
	defaults,
	getColor,
	HEX_COLOR,
	MAX_DURATION,
	MAX_TOASTS,
	MIN_DURATION,
	MIN_TOASTS,
	PRESET_COLORS,
} from '../config'
import { currentUserId, openProfile } from '../discord'
import {
	findByKey,
	friendRemovedNotice,
	messageNotice,
	present,
	refresh,
	serverRemovedNotice,
	showNotice,
	statusNotice,
	typingNotice,
} from '../notify'
import { toasts } from '../toasts'
import { LivePreview } from './preview'
import type { PluginSettingsComponent } from '@valenced/plugins/types'
import type { ComponentProps } from 'react'
import type { ColorKey, DurationKey, UserNotifySettings } from '../config'

const D: any = Design

type Set = (patch: Partial<UserNotifySettings>) => void
type Key = keyof UserNotifySettings

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function ResetRow({
	s,
	set,
	keys,
	label = 'Reset to Default',
}: {
	s: UserNotifySettings
	set: Set
	keys: Key[]
	label?: string
}) {
	const { TableRow } = D
	const changed = keys.some(key => !same(s[key], defaults[key]))
	return (
		<TableRow
			label={label}
			subLabel={changed ? undefined : 'Already default'}
			icon={<TableRowAssetIcon name="RefreshIcon" />}
			disabled={!changed}
			onPress={() => {
				const patch: Partial<UserNotifySettings> = {}
				for (const key of keys)
					(patch as any)[key] = structuredCopy(defaults[key])
				set(patch)
				notice('Reset to default')
			}}
		/>
	)
}

const structuredCopy = <T,>(value: T): T =>
	value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value

const notice = (text: string, variant: 'success' | 'critical' = 'success') =>
	toasts()?.show({ content: text, variant, duration: 2000 })

function useSharedSettings() {
	const api = toasts()
	const [snapshot, setSnapshot] = useState(() => api?.settings.get())
	useEffect(
		() => api?.settings.subscribe(() => setSnapshot(api.settings.get())),
		[api],
	)
	return snapshot
}

function Radio<T extends string>({
	title,
	value,
	options,
	onChange,
}: {
	title: string
	value: T
	options: Array<{ value: T; label: string; subLabel?: string }>
	onChange: (value: T) => void
}) {
	const { TableRadioGroup, TableRadioRow } = D
	return (
		<TableRadioGroup title={title} value={value} onChange={onChange}>
			{options.map(option => (
				<TableRadioRow
					key={option.value}
					label={option.label}
					subLabel={option.subLabel}
					value={option.value}
				/>
			))}
		</TableRadioGroup>
	)
}

function PreviewGroup({ s }: { s: UserNotifySettings }) {
	const { TableRowGroup } = D
	const shared = useSharedSettings()
	return (
		<TableRowGroup title="Preview">
			<View style={{ padding: 12 }}>
				<LivePreview s={s} shape={shared} />
			</View>
		</TableRowGroup>
	)
}

function TryItGroup() {
	const { TableRowGroup, TableRow } = D
	const me = currentUserId()
	const place = {
		kind: 'server' as const,
		guildName: 'Server',
		channelName: 'general',
	}
	const open = () => me && openProfile(me)

	const message = () => {
		if (!me) return
		present({
			...messageNotice(
				me,
				'preview',
				place,
				'This is how a message preview looks 👋',
				1,
				undefined,
				() => {},
			),
			key: 'preview:message',
			onPress: open,
		})
	}

	const typing = () => {
		if (!me) return
		const key = 'preview:typing'
		present({ ...typingNotice(me, 'preview', place), key, onPress: open })
		setTimeout(() => {
			const entry = findByKey(key)
			if (!entry) return
			refresh(
				entry.id,
				{
					...messageNotice(
						me,
						'preview',
						place,
						'Typing turned into this message ✨',
						1,
						undefined,
						() => {},
					),
					key,
					onPress: open,
				},
				true,
			)
		}, 1800)
	}

	const status = () => {
		if (!me) return
		;['online', 'idle', 'dnd', 'offline'].forEach((value, index) =>
			setTimeout(
				() =>
					showNotice({
						...statusNotice(me, value),
						key: 'preview:status',
						onPress: open,
					}),
				index * 900,
			),
		)
	}

	const removals = () => {
		if (!me) return
		present({ ...friendRemovedNotice(me), key: 'preview:friend' })
		setTimeout(
			() =>
				present({
					...serverRemovedNotice({ id: 'preview', name: 'Server' }),
					key: 'preview:server',
				}),
			900,
		)
	}

	return (
		<TableRowGroup title="Try It">
			<TableRow
				label="Message"
				subLabel="With the message preview"
				icon={<TableRowAssetIcon name="ChatIcon" />}
				arrow
				onPress={message}
			/>
			<TableRow
				label="Typing → Message"
				subLabel="Typing turns into the message"
				icon={<TableRowAssetIcon name="PencilIcon" />}
				arrow
				onPress={typing}
			/>
			<TableRow
				label="Status Changes"
				subLabel="Online, idle, do not disturb, offline"
				icon={<TableRowAssetIcon name="UserCircleIcon" />}
				arrow
				onPress={status}
			/>
			<TableRow
				label="Removals"
				subLabel="Unfriended and removed from a server"
				icon={<TableRowAssetIcon name="UserMinusIcon" />}
				arrow
				onPress={removals}
			/>
		</TableRowGroup>
	)
}

function UserIdGroups({ s, set }: { s: UserNotifySettings; set: Set }) {
	const { TableRowGroup, TableRow, Stack, TextInput } = D
	const [value, setValue] = useState('')
	const add = () => {
		const id = value.trim()
		if (!/^\d{15,22}$/.test(id))
			return notice('Enter a valid user ID', 'critical')
		if (s.userIds.includes(id))
			return notice('User ID already exists', 'critical')
		set({ userIds: [...s.userIds, id] })
		setValue('')
		notice('User ID added')
	}
	const trash = getAssetIdByName('TrashIcon')
	return (
		<>
			<TableRowGroup
				title="Extra People"
				description="Turn on Developer Mode, open their profile, tap the three dots and copy their ID."
			>
				<Stack style={{ padding: 12 }}>
					<TextInput
						placeholder="Paste a user ID"
						value={value}
						onChange={setValue}
						isClearable
						keyboardType="number-pad"
						onSubmitEditing={add}
						returnKeyType="done"
					/>
				</Stack>
				<TableRow
					label="Add User"
					subLabel="Track this person's activity"
					icon={<TableRowAssetIcon name="UserPlusIcon" />}
					arrow
					disabled={!value.trim()}
					onPress={add}
				/>
			</TableRowGroup>
			{s.userIds.length ? (
				<TableRowGroup title={`Tracked IDs (${s.userIds.length})`}>
					{s.userIds.map(id => (
						<TableRow
							key={id}
							label={id}
							icon={<TableRowAssetIcon name="UserCircleIcon" />}
							trailing={
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Remove"
									hitSlop={8}
									onPress={() => {
										set({ userIds: s.userIds.filter(x => x !== id) })
										notice('User ID removed')
									}}
								>
									{trash !== undefined ? (
										<Image
											source={trash}
											style={{ width: 20, height: 20, tintColor: '#F23F43' }}
										/>
									) : null}
								</Pressable>
							}
						/>
					))}
				</TableRowGroup>
			) : null}
		</>
	)
}

function ToastLimitRow({
	value,
	onChange,
}: {
	value: number
	onChange: (count: number) => void
}) {
	const { TableRow, Stack, Slider } = D
	const [count, setCount] = useState(value)
	useEffect(() => setCount(value), [value])
	return (
		<>
			<TableRow
				label="Toasts at Once"
				subLabel={`${count} ${count === 1 ? 'toast' : 'toasts'}${count === defaults.maxToasts ? ' · default' : ''} · the oldest closes for a new one`}
			/>
			<Stack style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
				<Slider
					step={1}
					value={count}
					minimumValue={MIN_TOASTS}
					maximumValue={MAX_TOASTS}
					onValueChange={(v: number) => setCount(Math.round(v))}
					onSlidingComplete={(v: number) => onChange(Math.round(v))}
				/>
			</Stack>
		</>
	)
}

function DurationRow({
	label,
	value,
	fallback,
	disabled,
	onChange,
}: {
	label: string
	value: number
	fallback: number
	disabled: boolean
	onChange: (seconds: number) => void
}) {
	const { TableRow, Stack, Slider, IconButton } = D
	const [seconds, setSeconds] = useState(value)
	useEffect(() => setSeconds(value), [value])
	const snap = (v: number) => Math.round(v * 2) / 2
	const refresh = getAssetIdByName('RefreshIcon')
	return (
		<>
			<TableRow
				label={label}
				subLabel={
					disabled
						? 'Until tapped'
						: `${seconds} ${seconds === 1 ? 'second' : 'seconds'}${seconds === fallback ? ' · default' : ''}`
				}
				trailing={
					!disabled && seconds !== fallback && refresh !== undefined ? (
						<IconButton
							icon={refresh}
							accessibilityLabel={`Reset ${label}`}
							size="sm"
							variant="tertiary"
							onPress={() => {
								setSeconds(fallback)
								onChange(fallback)
							}}
						/>
					) : undefined
				}
			/>
			{disabled ? null : (
				<Stack style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
					<Slider
						step={0.5}
						value={seconds}
						minimumValue={MIN_DURATION}
						maximumValue={MAX_DURATION}
						onValueChange={(v: number) => setSeconds(snap(v))}
						onSlidingComplete={(v: number) => onChange(snap(v))}
					/>
				</Stack>
			)}
		</>
	)
}

const DURATIONS: Array<[DurationKey, string]> = [
	['privateDuration', 'DMs & Groups'],
	['serverDuration', 'Servers'],
	['typingDuration', 'Typing'],
	['statusDuration', 'Status'],
	['removalDuration', 'Removals'],
]

function Swatch({ color }: { color: string }) {
	return (
		<View
			style={{
				width: 24,
				height: 24,
				borderRadius: 12,
				backgroundColor: color,
				borderWidth: 1,
				borderColor: 'rgba(128,128,128,0.5)',
			}}
		/>
	)
}

function ColorEditor({
	value,
	fallback,
	onChange,
}: {
	value: string
	fallback: string
	onChange: (color: string) => void
}) {
	const { Stack, TextInput, Button } = D
	const refresh = getAssetIdByName('RefreshIcon')
	const [hex, setHex] = useState(value)
	useEffect(() => setHex(value), [value])
	const valid = HEX_COLOR.test(hex)
	return (
		<Stack spacing={12} style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
			<Stack direction="horizontal" spacing={8} style={{ flexWrap: 'wrap' }}>
				{PRESET_COLORS.map(color => {
					const selected = value.toLowerCase() === color.toLowerCase()
					return (
						<Pressable
							key={color}
							accessibilityRole="button"
							accessibilityLabel={color}
							accessibilityState={{ selected }}
							onPress={() => onChange(color)}
							style={{
								width: 30,
								height: 30,
								borderRadius: 15,
								backgroundColor: color,
								borderWidth: selected ? 3 : 1,
								borderColor: selected ? '#5865F2' : 'rgba(128,128,128,0.5)',
							}}
						/>
					)
				})}
			</Stack>
			<TextInput
				placeholder="#RRGGBB"
				value={hex}
				maxLength={7}
				status={valid ? 'default' : 'error'}
				errorMessage={valid ? undefined : 'Use a hex color like #00A8FC'}
				onChange={(next: string) => {
					setHex(next)
					if (HEX_COLOR.test(next)) onChange(next)
				}}
			/>
			<Button
				text="Reset to Default"
				icon={refresh}
				variant="secondary"
				size="sm"
				disabled={value.toLowerCase() === fallback.toLowerCase()}
				onPress={() => onChange(fallback)}
			/>
		</Stack>
	)
}

const COLOR_ROWS: Array<[ColorKey, string, string]> = [
	['user', 'Name', 'Their name in every notification'],
	['server', 'Server', 'Server names'],
	['channel', 'Channel', 'Channel names'],
	['place', 'DM & Group', 'DMs and group names'],
]

function ColorsGroup({ s, set }: { s: UserNotifySettings; set: Set }) {
	const { TableRowGroup, TableRow } = D
	const [open, setOpen] = useState<ColorKey | undefined>()
	return (
		<TableRowGroup
			title="Colors"
			description="The preview above changes as you pick."
		>
			{COLOR_ROWS.map(([key, label, subLabel]) => {
				const color = getColor(key, s.colors)
				return (
					<View key={key}>
						<TableRow
							label={label}
							subLabel={`${subLabel} · ${color.toUpperCase()}`}
							trailing={<Swatch color={color} />}
							onPress={() => setOpen(open === key ? undefined : key)}
						/>
						{open === key ? (
							<ColorEditor
								value={color}
								fallback={defaults.colors[key]}
								onChange={next => set({ colors: { ...s.colors, [key]: next } })}
							/>
						) : null}
					</View>
				)
			})}
			<ResetRow s={s} set={set} keys={['colors']} label="Reset All Colors" />
		</TableRowGroup>
	)
}

function SharedGroups() {
	const { TableRowGroup, TableRow, TableSwitchRow } = D
	const shared = useSharedSettings()
	const api = toasts()
	if (!api || !shared) return null
	return (
		<>
			<TableRowGroup
				title="Shared Toast Settings"
				description="These apply to every plugin that uses the Toast API."
			>
				<TableSwitchRow
					label="Show Subtitles"
					subLabel="The message preview under each notification"
					value={shared.showSubtitle}
					onValueChange={(showSubtitle: boolean) =>
						api.settings.set({ showSubtitle })
					}
				/>
				<TableSwitchRow
					label="Shadow"
					subLabel="Lifts notifications off the screen"
					value={shared.shadow}
					onValueChange={(shadow: boolean) => api.settings.set({ shadow })}
				/>
				<TableRow
					label="Reset Shared Settings"
					subLabel="Restores the Toast API defaults for every plugin"
					arrow
					onPress={() => {
						api.settings.reset()
						notice('Shared toast settings reset')
					}}
				/>
			</TableRowGroup>
		</>
	)
}

export function SettingsPage({
	api: { jsonStorage },
}: ComponentProps<
	PluginSettingsComponent<{ jsonStorage: UserNotifySettings }>
>) {
	const { TableRowGroup, TableSwitchRow } = D
	const stored: Partial<UserNotifySettings> = jsonStorage.use() ?? {}
	const s: UserNotifySettings = {
		...defaults,
		...stored,
		colors: { ...defaults.colors, ...(stored.colors ?? {}) },
		iconStyle: stored.iconStyle === 'glyph' ? 'glyph' : 'avatar',
	}
	const set: Set = patch => void jsonStorage.set(patch)

	const toggle = (
		key: keyof UserNotifySettings,
		label: string,
		subLabel: string,
		icon?: string,
	) => (
		<TableSwitchRow
			label={label}
			subLabel={subLabel}
			icon={icon ? <TableRowAssetIcon name={icon} /> : undefined}
			value={!!s[key]}
			onValueChange={(value: boolean) =>
				set({ [key]: value } as Partial<UserNotifySettings>)
			}
		/>
	)

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 38 }}
			keyboardShouldPersistTaps="handled"
		>
			<Page>
				<TryItGroup />

				<TableRowGroup title="Activity">
					{toggle(
						'notifyMessages',
						'Messages',
						'Tap to jump to the message',
						'ChatIcon',
					)}
					{toggle(
						'notifyTyping',
						'Typing',
						'Tap to open the chat',
						'PencilIcon',
					)}
					{toggle(
						'notifyStatus',
						'Status Changes',
						'Tap to open their profile',
						'UserCircleIcon',
					)}
				</TableRowGroup>

				<TableRowGroup title="Removals">
					{toggle(
						'notifyFriendRemoved',
						'Unfriended',
						'Someone removed you as a friend. Tap to see their avatar',
						'UserMinusIcon',
					)}
					{toggle(
						'notifyServerRemoved',
						'Removed From a Server',
						'You were kicked or banned from a server',
						'DoorExitIcon',
					)}
					{toggle(
						'notifyGroupRemoved',
						'Removed From a Group',
						'Someone removed you from a group DM',
						'GroupIcon',
					)}
				</TableRowGroup>

				<TableRowGroup title="Who">
					{toggle(
						'trackFriends',
						'Track Friends',
						'Activity from everyone on your friends list',
						'FriendsIcon',
					)}
				</TableRowGroup>

				<UserIdGroups s={s} set={set} />

				<TableRowGroup title="Behavior">
					<ToastLimitRow
						value={s.maxToasts}
						onChange={maxToasts => set({ maxToasts })}
					/>
					{toggle(
						'showPreview',
						'Message Preview',
						'Show what they wrote under the notification',
					)}
					{toggle(
						'groupMessages',
						'Group Bursts',
						'Several messages in a row update one notification',
					)}
					{toggle(
						'quietInOpenChat',
						'Quiet in Open Chat',
						'Skip the chat you are in and clear its notifications',
					)}
					{toggle(
						'keepOnPress',
						'Keep After Tapping',
						'Leave the notification on screen after you tap it',
					)}
					{toggle(
						'sticky',
						'Stay Until Tapped',
						'Notifications never time out on their own',
					)}
				</TableRowGroup>

				<Radio
					title="Icon"
					value={s.iconStyle}
					options={[
						{
							value: 'avatar',
							label: 'Avatar',
							subLabel: 'Their avatar, with a small event icon',
						},
						{
							value: 'glyph',
							label: 'Event Icon',
							subLabel: 'A colored event icon, with their avatar',
						},
					]}
					onChange={iconStyle => set({ iconStyle })}
				/>

				<Radio
					title="Avatar Position"
					value={s.iconSide}
					options={[
						{ value: 'left', label: 'Left' },
						{ value: 'right', label: 'Right' },
					]}
					onChange={iconSide => set({ iconSide })}
				/>

				<Radio
					title="Position"
					value={s.position}
					options={[
						{ value: 'top', label: 'Top' },
						{ value: 'bottom', label: 'Bottom' },
					]}
					onChange={position => set({ position })}
				/>

				<TableRowGroup title="Accent">
					{toggle(
						'accentStripe',
						'Accent Stripe',
						'A colored edge in their name or status color',
					)}
				</TableRowGroup>

				<PreviewGroup s={s} />
				<ColorsGroup s={s} set={set} />

				<TableRowGroup title="Durations">
					{DURATIONS.map(([key, label]) => (
						<DurationRow
							key={key}
							label={label}
							value={s[key]}
							fallback={defaults[key]}
							disabled={s.sticky}
							onChange={value =>
								set({ [key]: value } as Partial<UserNotifySettings>)
							}
						/>
					))}
					<ResetRow
						s={s}
						set={set}
						keys={DURATIONS.map(([key]) => key)}
						label="Reset All Durations"
					/>
				</TableRowGroup>

				<SharedGroups />
			</Page>
		</ScrollView>
	)
}
