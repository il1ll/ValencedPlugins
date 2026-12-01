import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { callNativeMethod } from '@valenced/modules/native'
import { useEffect, useState } from 'react'
import { Image, ScrollView, View } from 'react-native'
import type { JsonStorage } from '@valenced/json-storage'

type Style =
	| 'classic'
	| 'crystal'
	| 'minecraft'
	| 'rain'
	| 'pixelrain'
	| 'sakura'
	| 'leaves'
	| 'confetti'
	| 'stars'
	| 'hearts'
	| 'bubbles'
	| 'fireflies'

type Color =
	| 'auto'
	| 'white'
	| 'ice'
	| 'silver'
	| 'gold'
	| 'pink'
	| 'red'
	| 'green'
	| 'purple'

interface SnowSettings {
	version: number
	enabled: boolean
	style: Style
	amount: number
	speed: number
	size: number
	wind: number
	sway: number
	opacity: number
	color: Color
}

const VERSION = 2

const defaults: SnowSettings = {
	version: VERSION,
	enabled: true,
	style: 'crystal',
	amount: 90,
	speed: 1,
	size: 1,
	wind: 0,
	sway: 50,
	opacity: 85,
	color: 'auto',
}

const STYLES: { value: Style; label: string; subLabel: string }[] = [
	{
		value: 'crystal',
		label: 'Crystal',
		subLabel: 'Six-armed spinning snowflakes',
	},
	{ value: 'classic', label: 'Classic', subLabel: 'Soft round snow' },
	{
		value: 'minecraft',
		label: 'Minecraft Snow',
		subLabel: 'Blocky pixel flakes in drifting layers',
	},
	{ value: 'rain', label: 'Rain', subLabel: 'Fast falling raindrops' },
	{
		value: 'pixelrain',
		label: 'Minecraft Rain',
		subLabel: 'Blocky pixel rain streaks',
	},
	{ value: 'sakura', label: 'Sakura', subLabel: 'Pink cherry blossom petals' },
	{ value: 'leaves', label: 'Autumn Leaves', subLabel: 'Tumbling fall leaves' },
	{
		value: 'confetti',
		label: 'Confetti',
		subLabel: 'Colorful flipping confetti',
	},
	{ value: 'stars', label: 'Stars', subLabel: 'Slow twinkling sparkles' },
	{ value: 'hearts', label: 'Hearts', subLabel: 'Hearts floating upward' },
	{ value: 'bubbles', label: 'Bubbles', subLabel: 'Bubbles rising up' },
	{
		value: 'fireflies',
		label: 'Fireflies',
		subLabel: 'Glowing, wandering lights',
	},
]

const COLORS: { value: Color; label: string }[] = [
	{ value: 'auto', label: 'Auto' },
	{ value: 'white', label: 'White' },
	{ value: 'ice', label: 'Ice Blue' },
	{ value: 'silver', label: 'Silver' },
	{ value: 'gold', label: 'Gold' },
	{ value: 'pink', label: 'Pink' },
	{ value: 'red', label: 'Red' },
	{ value: 'green', label: 'Green' },
	{ value: 'purple', label: 'Purple' },
]

const D: any = Design

let storage: JsonStorage<SnowSettings> | undefined

const current = (): SnowSettings => ({ ...defaults, ...storage?.cache })

function payload(settings: SnowSettings) {
	return JSON.stringify({
		...settings,
		sway: settings.sway / 100,
		opacity: settings.opacity / 100,
		wind: settings.wind / 100,
	})
}

function push() {
	void (callNativeMethod as any)('com.coder.snowy.configure', [
		payload(current()),
	]).catch(() => {})
}

function save(patch: Partial<SnowSettings>) {
	void storage?.set(patch).then(push)
}

function SliderRow({
	label,
	value,
	min,
	max,
	step,
	format,
	onDone,
}: {
	label: string
	value: number
	min: number
	max: number
	step: number
	format: (value: number) => string
	onDone: (value: number) => void
}) {
	const { Text, Slider } = D
	const [dragging, setDragging] = useState<number | null>(null)
	const shown = dragging ?? value

	return (
		<View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
			<View
				style={{
					flexDirection: 'row',
					justifyContent: 'space-between',
					alignItems: 'center',
				}}
			>
				<Text variant="text-md/semibold" color="text-default">
					{label}
				</Text>
				<Text variant="text-md/normal" color="text-muted">
					{format(shown)}
				</Text>
			</View>
			<Slider
				value={value}
				minimumValue={min}
				maximumValue={max}
				step={step}
				onValueChange={(next: number) => setDragging(next)}
				onSlidingComplete={(next: number) => {
					setDragging(null)
					onDone(next)
				}}
			/>
		</View>
	)
}

function Preview({ settings }: { settings: SnowSettings }) {
	const [uri, setUri] = useState<string | null>(null)
	const key = payload({ ...settings, enabled: true })

	useEffect(() => {
		let alive = true
		;(callNativeMethod as any)('com.coder.snowy.preview', [key, 320, 110])
			.then((value: string) => {
				if (alive && typeof value === 'string') setUri(value)
			})
			.catch(() => {})
		return () => {
			alive = false
		}
	}, [key])

	return (
		<View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
			<View
				style={{
					width: '100%',
					aspectRatio: 320 / 110,
					borderRadius: 12,
					overflow: 'hidden',
					backgroundColor: '#1E1F22',
				}}
			>
				{uri && (
					<Image
						source={{ uri }}
						style={{ width: '100%', height: '100%' }}
						resizeMode="cover"
					/>
				)}
			</View>
		</View>
	)
}

const round = (value: number, digits = 2) => {
	const factor = 10 ** digits
	return Math.round(value * factor) / factor
}

function SettingsPage() {
	const {
		TableRowGroup,
		TableSwitchRow,
		TableRadioGroup,
		TableRadioRow,
		TableRow,
	} = D
	const settings = { ...defaults, ...storage?.use() }

	return (
		<ScrollView
			style={{ flex: 1 }}
			contentContainerStyle={{ paddingBottom: 38 }}
		>
			<Page>
				<TableRowGroup title="Snowy">
					<TableSwitchRow
						label="Show Effect"
						subLabel="Show the falling effect over Discord"
						icon={<TableRowAssetIcon name="SparklesIcon" />}
						value={settings.enabled}
						onValueChange={(value: boolean) => save({ enabled: value })}
					/>
				</TableRowGroup>
				<TableRadioGroup
					title="Effect"
					value={settings.style}
					onChange={(value: Style) => save({ style: value })}
				>
					{STYLES.map(style => (
						<TableRadioRow
							key={style.value}
							label={style.label}
							subLabel={style.subLabel}
							value={style.value}
						/>
					))}
				</TableRadioGroup>
				<TableRowGroup
					title="Color"
					description="Auto uses each effect's natural colors."
				>
					<Preview settings={settings} />
				</TableRowGroup>
				<TableRadioGroup
					value={settings.color}
					onChange={(value: Color) => save({ color: value })}
				>
					{COLORS.map(color => (
						<TableRadioRow
							key={color.value}
							label={color.label}
							value={color.value}
						/>
					))}
				</TableRadioGroup>
				<TableRowGroup title="Motion">
					<SliderRow
						label="Amount"
						value={settings.amount}
						min={10}
						max={400}
						step={5}
						format={value => `${Math.round(value)}`}
						onDone={value => save({ amount: Math.round(value) })}
					/>
					<SliderRow
						label="Speed"
						value={settings.speed}
						min={0.2}
						max={3}
						step={0.05}
						format={value => `${round(value, 1)}x`}
						onDone={value => save({ speed: round(value) })}
					/>
					<SliderRow
						label="Wind"
						value={settings.wind}
						min={-100}
						max={100}
						step={5}
						format={value =>
							value === 0
								? 'None'
								: value < 0
									? `${Math.round(-value)}% left`
									: `${Math.round(value)}% right`
						}
						onDone={value => save({ wind: Math.round(value) })}
					/>
					<SliderRow
						label="Sway"
						value={settings.sway}
						min={0}
						max={100}
						step={5}
						format={value => `${Math.round(value)}%`}
						onDone={value => save({ sway: Math.round(value) })}
					/>
				</TableRowGroup>
				<TableRowGroup title="Look">
					<SliderRow
						label="Size"
						value={settings.size}
						min={0.5}
						max={3}
						step={0.05}
						format={value => `${round(value, 1)}x`}
						onDone={value => save({ size: round(value) })}
					/>
					<SliderRow
						label="Opacity"
						value={settings.opacity}
						min={10}
						max={100}
						step={5}
						format={value => `${Math.round(value)}%`}
						onDone={value => save({ opacity: Math.round(value) })}
					/>
				</TableRowGroup>
				<TableRowGroup>
					<TableRow
						label="Reset to Defaults"
						icon={<TableRowAssetIcon name="RetryIcon" />}
						onPress={() => save({ ...defaults })}
					/>
				</TableRowGroup>
			</Page>
		</ScrollView>
	)
}

export default plugin<{ jsonStorage: SnowSettings }>({
	jsonStorage: {
		load: true,
		default: defaults,
	},
	async start({ cleanup, jsonStorage }) {
		storage = jsonStorage
		try {
			await jsonStorage.get()
		} catch {}
		const saved = jsonStorage.cache as Partial<SnowSettings> | undefined
		if (saved && (saved.version ?? 0) < VERSION)
			await jsonStorage
				.set({
					version: VERSION,
					style:
						!saved.style || (saved.style as string) === 'classic'
							? 'crystal'
							: saved.style,
					color:
						!saved.color || (saved.color as string) === 'white'
							? 'auto'
							: saved.color,
				})
				.catch(() => {})
		push()
		cleanup(jsonStorage.subscribe(push))
		cleanup(() => {
			storage = undefined
		})
	},
	SettingsComponent: SettingsPage,
})
