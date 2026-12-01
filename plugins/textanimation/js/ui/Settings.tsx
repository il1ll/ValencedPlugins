import * as components from '@valenced/components'
import { Design } from '@valenced/discord/design'
import * as React from 'react'
import * as ReactNative from 'react-native'
import { callNative, PRESETS } from '../native'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Credit } from '../shared/ui/credit'
import { FieldRow } from './fieldGroup'
import { useBottomPadding } from './safeArea'
import { applyPreset, update, useSettings } from './state'
import type { TextAnimationStorage } from '../native'

type S = TextAnimationStorage

type Row =
	| {
			kind: 'switch'
			key: string
			label: string
			note?: string
			when?: (s: S) => boolean
			advanced?: boolean
	  }
	| {
			kind: 'slider'
			key: string
			label: string
			min: number
			max: number
			step?: number
			unit?: string
			note?: string
			when?: (s: S) => boolean
			advanced?: boolean
	  }
	| {
			kind: 'choice'
			key: string
			label: string
			options: string[]
			note?: string
			when?: (s: S) => boolean
			advanced?: boolean
	  }
	| {
			kind: 'colour'
			prefix: 'ca' | 'cb'
			label: string
			when?: (s: S) => boolean
			advanced?: boolean
	  }

interface Section {
	title: string
	icon: string
	summary: (s: S) => string
	rows: Row[]
}

const EASING = [
	'Soft',
	'Linear',
	'Cubic',
	'Overshoot',
	'Spring',
	'Bounce',
	'Sharp start',
	'Smooth build-up',
]
const SLIDE_DIR = [
	'From above',
	'From below',
	'From the left',
	'From the right',
	'Random',
]
const TILT_DIR = ['Left', 'Right', 'Alternating', 'Random']
const PIVOT = ['Letter centre', 'Letter bottom', 'Letter top']
const BLUR_MODE = ['Soft', 'Light']
const GLOW = [
	'Rainbow',
	'TikTok pink',
	'TikTok cyan',
	'Accent',
	'Gold neon',
	'White neon',
	'Green neon',
	'Purple neon',
	'Custom colour',
]
const STYLE = [
	'Dust',
	'Snowflakes',
	'Sakura',
	'Letters',
	'Fall',
	'Sand',
	'Smoke',
	'Bubbles',
	'Sparks',
]
const SPARK = [
	'TikTok',
	'Neon',
	'Fire',
	'Rainbow',
	'Text colour',
	'Custom colours',
]
const SMOKE_TONE = ['Letter colour', 'Grey', 'Smouldering', 'Spark colours']
const SEND_PRESET = [
	'From the button',
	'Letters take off',
	'Letter burst',
	'Letter whirl',
	'Comets',
	'Fireworks',
	'Confetti',
	'Hearts',
	'Star rain',
	'Whirl into the button',
]
const SEND_PALETTE = [
	'Same as deleting',
	'TikTok',
	'Neon',
	'Fire',
	'Rainbow',
	'Text colour',
	'Gold',
	'Ice',
	'Sunset',
	'Candy',
	'Matrix',
	'Ocean',
	'Sakura',
	'Lavender',
	'Telegram',
	'Toxic',
	'Monochrome',
	'Confetti mix',
]
const SEND_SHAPE = [
	'Same as deleting',
	'Dots',
	'Spark streaks',
	'Snowflakes',
	'Sakura petals',
	'Bubbles',
	'Hearts',
	'Confetti',
	'Letters',
]
const SEND_DIR = ['Clockwise', 'Anticlockwise', 'Mixed']
const SEND_MOTION = ['Same as the effect', ...EASING, 'Vortex']
const CARET_SHAPE = ['Bar', 'Rectangle', 'Underline', 'Block']
const CARET_COLOUR = [
	'Accent',
	'Text colour',
	'White',
	'Purple',
	'Pink',
	'Cyan',
	'Rainbow',
	'Gold',
	'Green',
	'Custom colour',
]

const particles = (s: S) => !!s.particles
const smoke = (s: S) => !!s.particles && s.style === 6
const sending = (s: S) => !!s.send_particles
const caret = (s: S) => !!s.caret

const SECTIONS: Section[] = [
	{
		title: 'Typing',
		icon: 'TextIcon',
		summary: s =>
			[
				EASING[Number(s.easing)] ?? EASING[0],
				`${s.duration} ms`,
				s.slide ? 'Slide' : '',
				s.scale ? 'Grow' : '',
			]
				.filter(Boolean)
				.join(' · '),
		rows: [
			{
				kind: 'slider',
				key: 'duration',
				label: 'Letter speed',
				min: 80,
				max: 800,
				step: 10,
				unit: ' ms',
			},
			{
				kind: 'choice',
				key: 'easing',
				label: 'Motion curve',
				options: EASING,
				note: 'How the speed changes: smooth, springy, bouncy…',
			},
			{
				kind: 'switch',
				key: 'slide',
				label: 'Slide in',
				note: 'Each letter flies into its place.',
			},
			{
				kind: 'choice',
				key: 'slide_dir',
				label: 'Slide from',
				options: SLIDE_DIR,
				when: s => !!s.slide,
			},
			{
				kind: 'slider',
				key: 'slide_dp',
				label: 'Slide distance',
				min: 0,
				max: 40,
				unit: ' dp',
				when: s => !!s.slide,
			},
			{
				kind: 'switch',
				key: 'scale',
				label: 'Grow in',
				note: 'Starts small and grows to full size.',
			},
			{
				kind: 'slider',
				key: 'scale_start',
				label: 'Starting size',
				min: 20,
				max: 250,
				step: 5,
				unit: '%',
				when: s => !!s.scale,
			},
			{
				kind: 'slider',
				key: 'tilt',
				label: 'Tilt',
				min: 0,
				max: 60,
				unit: '°',
				note: 'Swings upright as it lands.',
			},
			{
				kind: 'choice',
				key: 'tilt_dir',
				label: 'Tilt towards',
				options: TILT_DIR,
				when: s => Number(s.tilt) > 0,
			},
			{
				kind: 'slider',
				key: 'squash',
				label: 'Squash',
				min: 0,
				max: 60,
				unit: '%',
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'shake',
				label: 'Shake',
				min: 0,
				max: 12,
				unit: ' dp',
				advanced: true,
			},
			{
				kind: 'choice',
				key: 'pivot',
				label: 'Grows and tilts around',
				options: PIVOT,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'fade_start',
				label: 'Starting opacity',
				min: 0,
				max: 100,
				unit: '%',
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'stagger',
				label: 'Delay between letters',
				min: 0,
				max: 100,
				unit: ' ms',
				note: 'Pasted text ripples in one letter after another.',
			},
			{
				kind: 'slider',
				key: 'jitter',
				label: 'Speed variety',
				min: 0,
				max: 60,
				unit: '%',
				advanced: true,
			},
		],
	},
	{
		title: 'Blur',
		icon: 'EyeIcon',
		summary: s => (s.blur ? `Unblur · ${s.blur_dp} dp` : 'Off'),
		rows: [
			{
				kind: 'switch',
				key: 'blur',
				label: 'Unblur new letters',
				note: 'Starts blurry and comes into focus.',
			},
			{
				kind: 'slider',
				key: 'blur_dp',
				label: 'Blur strength',
				min: 1,
				max: 30,
				unit: ' dp',
				when: s => !!s.blur,
			},
			{
				kind: 'slider',
				key: 'blur_end',
				label: 'Sharp by',
				min: 20,
				max: 100,
				unit: '% of the way',
				when: s => !!s.blur,
				advanced: true,
			},
			{
				kind: 'choice',
				key: 'blur_mode',
				label: 'Blur type',
				options: BLUR_MODE,
				note: 'Light is faster on older phones.',
				when: s => !!s.blur,
				advanced: true,
			},
			{ kind: 'switch', key: 'blur_erase', label: 'Blur deleted letters' },
		],
	},
	{
		title: 'Glow',
		icon: 'SparklesIcon',
		summary: s => (s.glow ? (GLOW[Number(s.glow_mode)] ?? GLOW[0]) : 'Off'),
		rows: [
			{ kind: 'switch', key: 'glow', label: 'Glow after landing' },
			{
				kind: 'choice',
				key: 'glow_mode',
				label: 'Glow colour',
				options: GLOW,
				when: s => !!s.glow,
			},
			{
				kind: 'colour',
				prefix: 'ca',
				label: 'Custom colour',
				when: s => !!s.glow && s.glow_mode === 8,
			},
			{
				kind: 'slider',
				key: 'glow_ms',
				label: 'Glow length',
				min: 200,
				max: 3000,
				step: 50,
				unit: ' ms',
				when: s => !!s.glow,
			},
			{
				kind: 'switch',
				key: 'aura',
				label: 'Aura',
				note: 'A soft halo around glowing letters.',
				when: s => !!s.glow,
			},
			{
				kind: 'switch',
				key: 'gradient_text',
				label: 'Gradient letters',
				note: 'Pink to cyan while glowing.',
				when: s => !!s.glow,
			},
		],
	},
	{
		title: 'Deleting',
		icon: 'TrashIcon',
		summary: s =>
			s.particles
				? (STYLE[Number(s.style)] ?? STYLE[0])
				: s.ghosts
					? 'Fading ghost'
					: 'Off',
		rows: [
			{
				kind: 'switch',
				key: 'ghosts',
				label: 'Fading ghost',
				note: 'The deleted letter fades where it was.',
			},
			{ kind: 'switch', key: 'particles', label: 'Particles' },
			{
				kind: 'choice',
				key: 'style',
				label: 'Effect',
				options: STYLE,
				when: particles,
			},
			{
				kind: 'slider',
				key: 'amount',
				label: 'Amount',
				min: 1,
				max: 12,
				when: particles,
			},
			{
				kind: 'choice',
				key: 'spark_palette',
				label: 'Colours',
				options: SPARK,
				when: particles,
			},
			{
				kind: 'colour',
				prefix: 'ca',
				label: 'First colour',
				when: s => particles(s) && s.spark_palette === 5,
			},
			{
				kind: 'colour',
				prefix: 'cb',
				label: 'Second colour',
				when: s => particles(s) && s.spark_palette === 5,
			},
			{
				kind: 'slider',
				key: 'spark_size',
				label: 'Size',
				min: 50,
				max: 200,
				step: 5,
				unit: '%',
				when: particles,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'part_speed',
				label: 'Speed',
				min: 50,
				max: 250,
				step: 5,
				unit: '%',
				when: particles,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'part_life',
				label: 'Lifetime',
				min: 40,
				max: 250,
				step: 5,
				unit: '%',
				when: particles,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'wind',
				label: 'Wind (left ‹ › right)',
				min: -100,
				max: 100,
				step: 5,
				when: particles,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'smoke_density',
				label: 'Smoke density',
				min: 20,
				max: 160,
				step: 5,
				unit: '%',
				when: smoke,
			},
			{
				kind: 'slider',
				key: 'smoke_rise',
				label: 'Smoke rise',
				min: 30,
				max: 250,
				step: 5,
				unit: '%',
				when: smoke,
			},
			{
				kind: 'slider',
				key: 'smoke_spread',
				label: 'Smoke spread',
				min: 0,
				max: 200,
				step: 5,
				unit: '%',
				when: smoke,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'smoke_swirl',
				label: 'Smoke swirl',
				min: 0,
				max: 200,
				step: 5,
				unit: '%',
				when: smoke,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'smoke_hold',
				label: 'Letter shape held',
				min: 0,
				max: 100,
				step: 5,
				unit: '%',
				when: smoke,
				advanced: true,
			},
			{
				kind: 'choice',
				key: 'smoke_tone',
				label: 'Smoke colour',
				options: SMOKE_TONE,
				when: smoke,
			},
			{ kind: 'switch', key: 'haptic', label: 'Vibrate when deleting' },
		],
	},
	{
		title: 'Sending',
		icon: 'ArrowLargeRightIcon',
		summary: s =>
			s.send_particles
				? (SEND_PRESET[Number(s.send_preset)] ?? SEND_PRESET[0])
				: 'Off',
		rows: [
			{
				kind: 'switch',
				key: 'send_particles',
				label: 'Effect when sending',
				note: 'The message flies off as you tap Send.',
			},
			{
				kind: 'choice',
				key: 'send_preset',
				label: 'Effect',
				options: SEND_PRESET,
				when: sending,
			},
			{
				kind: 'choice',
				key: 'send_palette',
				label: 'Colours',
				options: SEND_PALETTE,
				when: sending,
			},
			{
				kind: 'choice',
				key: 'send_shape',
				label: 'Shape',
				options: SEND_SHAPE,
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_amount',
				label: 'Amount',
				min: 1,
				max: 8,
				when: sending,
			},
			{
				kind: 'slider',
				key: 'send_speed',
				label: 'Speed',
				min: 40,
				max: 300,
				step: 5,
				unit: '%',
				when: sending,
				advanced: true,
			},
			{
				kind: 'choice',
				key: 'send_motion',
				label: 'Flight',
				options: SEND_MOTION,
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_duration',
				label: 'Flight time',
				min: 150,
				max: 1500,
				step: 25,
				unit: ' ms',
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_arc',
				label: 'Path bend',
				min: -100,
				max: 100,
				step: 5,
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_wave',
				label: 'Take-off wave',
				min: 0,
				max: 200,
				step: 5,
				unit: '%',
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_swirl',
				label: 'Whirl strength',
				min: 0,
				max: 250,
				step: 5,
				unit: '%',
				when: sending,
				advanced: true,
			},
			{
				kind: 'choice',
				key: 'send_dir',
				label: 'Whirl direction',
				options: SEND_DIR,
				when: sending,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'send_morph',
				label: 'Letter morph smoothness',
				min: 0,
				max: 1500,
				step: 25,
				unit: ' ms',
				when: sending,
				advanced: true,
			},
			{
				kind: 'switch',
				key: 'send_guess',
				label: 'Guess the send',
				note: 'Catches sends from the keyboard too, not just the button.',
				when: sending,
				advanced: true,
			},
		],
	},
	{
		title: 'Cursor',
		icon: 'PencilIcon',
		summary: s =>
			s.caret
				? [
						CARET_SHAPE[Number(s.caret_shape)] ?? CARET_SHAPE[0],
						CARET_COLOUR[Number(s.caret_color)] ?? CARET_COLOUR[0],
						s.liquid ? 'Liquid' : '',
					]
						.filter(Boolean)
						.join(' · ')
				: 'Off',
		rows: [
			{ kind: 'switch', key: 'caret', label: 'Animated cursor' },
			{
				kind: 'choice',
				key: 'caret_shape',
				label: 'Shape',
				options: CARET_SHAPE,
				when: caret,
			},
			{
				kind: 'choice',
				key: 'caret_color',
				label: 'Colour',
				options: CARET_COLOUR,
				when: caret,
			},
			{
				kind: 'colour',
				prefix: 'ca',
				label: 'Custom colour',
				when: s => caret(s) && s.caret_color === 9,
			},
			{
				kind: 'slider',
				key: 'caret_width',
				label: 'Thickness',
				min: 10,
				max: 60,
				when: caret,
			},
			{
				kind: 'slider',
				key: 'caret_height',
				label: 'Height',
				min: 50,
				max: 120,
				step: 5,
				unit: '%',
				when: caret,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'caret_speed',
				label: 'Glide speed',
				min: 5,
				max: 100,
				when: caret,
			},
			{
				kind: 'switch',
				key: 'liquid',
				label: 'Liquid trail',
				note: 'Stretches out behind itself as it moves.',
				when: caret,
			},
			{
				kind: 'slider',
				key: 'caret_stretch',
				label: 'Trail stretch',
				min: 0,
				max: 200,
				step: 5,
				unit: '%',
				when: s => caret(s) && !!s.liquid,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'caret_glow',
				label: 'Glow',
				min: 0,
				max: 100,
				step: 5,
				unit: '%',
				when: caret,
				advanced: true,
			},
			{ kind: 'switch', key: 'blink', label: 'Blink', when: caret },
			{
				kind: 'slider',
				key: 'blink_ms',
				label: 'Blink period',
				min: 500,
				max: 2500,
				step: 50,
				unit: ' ms',
				when: s => caret(s) && !!s.blink,
				advanced: true,
			},
			{
				kind: 'switch',
				key: 'caret_jump',
				label: 'Jump between lines',
				when: caret,
				advanced: true,
			},
			{
				kind: 'switch',
				key: 'caret_dive',
				label: 'Dive into new letters',
				when: caret,
				advanced: true,
			},
			{
				kind: 'switch',
				key: 'caret_pulse',
				label: 'Pulse while idle',
				when: caret,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'caret_morph',
				label: 'Shape morph time',
				min: 20,
				max: 500,
				step: 10,
				unit: ' ms',
				when: caret,
				advanced: true,
			},
			{
				kind: 'switch',
				key: 'sel_effect',
				label: 'Liquid selection handles',
				when: caret,
			},
			{
				kind: 'slider',
				key: 'sel_stretch',
				label: 'Handle stretch',
				min: 0,
				max: 240,
				step: 5,
				unit: '%',
				when: s => caret(s) && !!s.sel_effect,
				advanced: true,
			},
			{
				kind: 'slider',
				key: 'sel_side',
				label: 'Handle reach',
				min: 0,
				max: 240,
				step: 5,
				unit: '%',
				when: s => caret(s) && !!s.sel_effect,
				advanced: true,
			},
		],
	},
	{
		title: 'General',
		icon: 'SettingsIcon',
		summary: s => (s.everywhere ? 'Every text field' : 'Message box only'),
		rows: [
			{
				kind: 'switch',
				key: 'everywhere',
				label: 'Every text field',
				note: 'Search, profile and settings boxes too, not just the message box. Password fields never animate.',
			},
			{
				kind: 'switch',
				key: 'eco',
				label: 'Battery saver',
				note: 'Lighter effects in power saving mode, and none when system animations are off.',
			},
		],
	},
]

function hsvToHex(h: number, s: number, v: number) {
	const sat = s / 100
	const val = v / 100
	const f = (n: number) => {
		const k = (n + h / 60) % 6
		return val - val * sat * Math.max(0, Math.min(k, 4 - k, 1))
	}
	const hex = (x: number) =>
		Math.round(x * 255)
			.toString(16)
			.padStart(2, '0')
	return `#${hex(f(5))}${hex(f(3))}${hex(f(1))}`
}

function SliderField({
	label,
	value,
	min,
	max,
	step,
	unit,
	note,
	onDone,
}: {
	label: string
	value: number
	min: number
	max: number
	step: number
	unit: string
	note?: string
	onDone: (value: number) => void
}) {
	const { View } = ReactNative
	const { Text, Slider } = Design as any
	const [dragging, setDragging] = React.useState<number | null>(null)
	const snap = (v: number) => Math.round(v / step) * step
	const shown = snap(dragging ?? value)

	return (
		<View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
			<View
				style={{
					flexDirection: 'row',
					justifyContent: 'space-between',
					alignItems: 'center',
					gap: 12,
				}}
			>
				<Text
					variant="text-md/semibold"
					color="text-default"
					style={{ flex: 1 }}
				>
					{label}
				</Text>
				<Text variant="text-md/normal" color="text-muted">
					{`${shown}${unit}`}
				</Text>
			</View>
			<Slider
				step={step}
				value={value}
				minimumValue={min}
				maximumValue={max}
				onValueChange={(v: number) => setDragging(v)}
				onSlidingComplete={(v: number) => {
					setDragging(null)
					onDone(snap(v))
				}}
			/>
			{note ? (
				<Text variant="text-xs/medium" color="text-muted">
					{note}
				</Text>
			) : null}
		</View>
	)
}

function PresetChips({ s }: { s: S }) {
	const { ScrollView } = ReactNative
	const { Button } = Design as any
	return (
		<ScrollView
			horizontal
			showsHorizontalScrollIndicator={false}
			contentContainerStyle={{
				gap: 8,
				paddingHorizontal: 16,
				paddingVertical: 12,
			}}
		>
			{PRESETS.map(preset => (
				<Button
					key={preset.name}
					text={preset.name}
					size="sm"
					variant="secondary"
					onPress={() => applyPreset(preset.values, s)}
				/>
			))}
		</ScrollView>
	)
}

export default function Settings() {
	const { Page } = components
	const { ScrollView, View } = ReactNative
	const {
		Stack,
		TableRowGroup,
		TableRow,
		TableSwitchRow,
		TableRadioGroup,
		TableRadioRow,
		TextInput,
	} = Design as any

	const s = useSettings()
	const [sample, setSample] = React.useState('')
	const [section, setSection] = React.useState<string | null>(null)
	const [more, setMore] = React.useState<Record<string, boolean>>({})
	const [open, setOpen] = React.useState<string | null>(null)
	const bottom = useBottomPadding()

	React.useEffect(() => {
		callNative('setPreview', [true]).catch(() => {})
		return () => {
			callNative('setPreview', [false]).catch(() => {})
		}
	}, [])

	const slider = (
		key: string,
		label: string,
		min: number,
		max: number,
		step = 1,
		unit = '',
		note?: string,
	) => (
		<SliderField
			key={key}
			label={label}
			value={Number(s[key])}
			min={min}
			max={max}
			step={step}
			unit={unit}
			note={note}
			onDone={value => update({ [key]: value })}
		/>
	)

	const renderRow = (row: Row, showAdvanced: boolean) => {
		if (row.when && !row.when(s)) return null
		if (row.advanced && !showAdvanced) return null
		switch (row.kind) {
			case 'switch':
				return (
					<TableSwitchRow
						key={row.key}
						label={row.label}
						subLabel={row.note}
						value={!!s[row.key]}
						onValueChange={(value: boolean) => update({ [row.key]: value })}
					/>
				)
			case 'slider':
				return slider(
					row.key,
					row.label,
					row.min,
					row.max,
					row.step ?? 1,
					row.unit ?? '',
					row.note,
				)
			case 'choice': {
				const current = Number(s[row.key])
				const id = row.key
				const expanded = open === id
				return (
					<React.Fragment key={id}>
						<TableRow
							label={row.label}
							subLabel={
								expanded && row.note
									? row.note
									: (row.options[current] ?? row.options[0])
							}
							trailing={
								<TableRowAssetIcon
									name={
										expanded ? 'ChevronSmallUpIcon' : 'ChevronSmallDownIcon'
									}
								/>
							}
							onPress={() => setOpen(expanded ? null : id)}
						/>
						{expanded ? (
							<TableRadioGroup
								key={`${id}-${current}`}
								defaultValue={String(current)}
								onChange={(value: string) => {
									update({ [row.key]: Number(value) })
									setOpen(null)
								}}
							>
								{row.options.map((name, index) => (
									<TableRadioRow
										key={name}
										label={name}
										value={String(index)}
									/>
								))}
							</TableRadioGroup>
						) : null}
					</React.Fragment>
				)
			}
			case 'colour': {
				const h = Number(s[`${row.prefix}_h`])
				const sat = Number(s[`${row.prefix}_s`])
				const v = Number(s[`${row.prefix}_v`])
				return (
					<React.Fragment key={row.prefix + row.label}>
						<FieldRow label={row.label}>
							<View
								style={{
									height: 28,
									borderRadius: 14,
									backgroundColor: hsvToHex(h, sat, v),
								}}
							/>
						</FieldRow>
						{slider(`${row.prefix}_h`, 'Hue', 0, 360, 5, '°')}
						{slider(`${row.prefix}_s`, 'Saturation', 0, 100, 1, '%')}
						{slider(`${row.prefix}_v`, 'Brightness', 0, 100, 1, '%')}
					</React.Fragment>
				)
			}
		}
	}

	return (
		<Page>
			<ScrollView
				contentContainerStyle={{ paddingBottom: bottom }}
				keyboardShouldPersistTaps="handled"
			>
				<Stack spacing={24}>
					<TableRowGroup title="Try It">
						<FieldRow
							label="Type here"
							description="The message box in any chat animates the same way. Arabic letters stay joined."
						>
							<TextInput
								placeholder="Typing smoothly…"
								value={sample}
								onChange={setSample}
							/>
						</FieldRow>
					</TableRowGroup>

					<TableRowGroup>
						<TableSwitchRow
							label="Text Animation"
							subLabel="Letters, deleting, sending and the cursor"
							icon={<TableRowAssetIcon name="MagicWandIcon" />}
							value={!!s.enabled}
							onValueChange={(enabled: boolean) => update({ enabled })}
						/>
					</TableRowGroup>

					{s.enabled ? (
						<>
							<TableRowGroup
								title="Quick Styles"
								description="Tap one to apply it. You can fine-tune it below."
							>
								<PresetChips s={s} />
							</TableRowGroup>

							{SECTIONS.map(item => {
								const expanded = section === item.title
								const hasAdvanced = item.rows.some(row => row.advanced)
								const showAdvanced = !!more[item.title]
								return (
									<TableRowGroup key={item.title}>
										<TableRow
											label={item.title}
											subLabel={item.summary(s)}
											icon={<TableRowAssetIcon name={item.icon} />}
											trailing={
												<TableRowAssetIcon
													name={
														expanded
															? 'ChevronSmallUpIcon'
															: 'ChevronSmallDownIcon'
													}
												/>
											}
											onPress={() => {
												setOpen(null)
												setSection(expanded ? null : item.title)
											}}
										/>
										{expanded
											? item.rows.map(row => renderRow(row, showAdvanced))
											: null}
										{expanded && hasAdvanced ? (
											<TableSwitchRow
												label="More Options"
												subLabel="Show fine-tuning for this section"
												value={showAdvanced}
												onValueChange={(value: boolean) =>
													setMore({ ...more, [item.title]: value })
												}
											/>
										) : null}
									</TableRowGroup>
								)
							})}

							<TableRowGroup>
								<TableRow
									label="Reset Everything"
									subLabel="Back to the defaults"
									icon={<TableRowAssetIcon name="RetryIcon" />}
									onPress={() => applyPreset({}, s)}
								/>
							</TableRowGroup>
						</>
					) : null}
					<Credit />
				</Stack>
			</ScrollView>
		</Page>
	)
}
