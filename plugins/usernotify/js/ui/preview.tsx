import { getAssetIdByName } from '@valenced/assets'
import { Image, Text, View } from 'react-native'
import { getColor } from '../config'
import { currentUserId, getAvatarUrl, getName } from '../discord'
import { Colored, EVENTS, placeSegments, statusInfo } from '../notify'
import { colors } from './theme'
import type { ReactNode } from 'react'
import type { UserNotifySettings } from '../config'
import type { Place } from '../discord'
import type { EventKind, Segment, StatusInfo } from '../notify'
import type { ToastApiSettings } from '../toasts'

type Shape = Pick<
	ToastApiSettings,
	| 'radius'
	| 'paddingX'
	| 'paddingY'
	| 'borderWidth'
	| 'iconSize'
	| 'showSubtitle'
>

const FALLBACK_SHAPE: Shape = {
	radius: 8,
	paddingX: 12,
	paddingY: 8,
	borderWidth: 1,
	iconSize: 24,
	showSubtitle: true,
}

interface MockProps {
	s: UserNotifySettings
	shape?: Partial<Shape>
	kind: EventKind
	segments: Segment[]
	subtitle?: string
	status?: StatusInfo
}

function Avatar({ size }: { size: number }) {
	const id = currentUserId()
	const uri = id
		? getAvatarUrl(id)
		: 'https://cdn.discordapp.com/embed/avatars/0.png'
	return (
		<Image
			source={{ uri }}
			style={{ width: size, height: size, borderRadius: size / 2 }}
		/>
	)
}

function Glyph({
	asset,
	color,
	size,
}: {
	asset: string
	color: string
	size: number
}) {
	const source = getAssetIdByName(asset)
	if (source === undefined) return null
	return (
		<Image
			source={source}
			style={{ width: size, height: size, tintColor: color }}
			resizeMode="contain"
		/>
	)
}

function Dot({ color, size }: { color: string; size: number }) {
	const dot = Math.max(10, Math.round(size * 0.55))
	return (
		<View style={{ width: size, alignItems: 'center' }}>
			<View
				style={{
					width: dot,
					height: dot,
					borderRadius: dot / 2,
					backgroundColor: color,
				}}
			/>
		</View>
	)
}

function TypingDots({ color }: { color: string }) {
	return (
		<View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
			{[0.45, 0.7, 1].map(opacity => (
				<View
					key={opacity}
					style={{
						width: 5,
						height: 5,
						borderRadius: 3,
						backgroundColor: color,
						opacity,
					}}
				/>
			))}
		</View>
	)
}

function icons(
	props: MockProps,
	size: number,
): { avatar: ReactNode; other: ReactNode } {
	const { s, kind, status } = props
	const event = EVENTS[kind]
	const accent = status?.color ?? getColor('user', s.colors)
	if (s.iconStyle === 'glyph')
		return {
			avatar: <Avatar size={size} />,
			other: <Glyph asset={event.asset} color={accent} size={size} />,
		}
	const other = status ? (
		<Dot color={status.color} size={size} />
	) : kind === 'typing' ? (
		<TypingDots color={accent} />
	) : (
		<Glyph asset={event.asset} color={accent} size={size} />
	)
	return { avatar: <Avatar size={size} />, other }
}

export function ToastMock(props: MockProps) {
	const { s, segments, subtitle, status } = props
	const shape = { ...FALLBACK_SHAPE, ...(props.shape ?? {}) }
	const size = shape.iconSize
	const { avatar, other } = icons(props, size)
	const accent = status?.color ?? getColor('user', s.colors)
	const leading = s.iconSide === 'left' ? avatar : other
	const trailing = s.iconSide === 'left' ? other : avatar
	return (
		<View
			style={{
				flexDirection: 'row',
				alignItems: 'center',
				gap: 10,
				backgroundColor: colors.toast,
				borderColor: colors.border,
				borderWidth: shape.borderWidth,
				borderRadius: shape.radius,
				paddingHorizontal: shape.paddingX,
				paddingVertical: shape.paddingY,
				...(s.accentStripe
					? { borderLeftWidth: 4, borderLeftColor: accent }
					: null),
			}}
		>
			{leading}
			<View style={{ flex: 1 }}>
				<Text
					numberOfLines={3}
					style={{ color: colors.heading, fontSize: 14, fontWeight: '600' }}
				>
					<Colored segments={segments} colors={s.colors} />
				</Text>
				{subtitle && shape.showSubtitle ? (
					<Text
						numberOfLines={3}
						style={{ color: colors.heading, fontSize: 14, opacity: 0.8 }}
					>
						{subtitle}
					</Text>
				) : null}
			</View>
			{trailing}
		</View>
	)
}

export function LivePreview({
	s,
	shape,
}: {
	s: UserNotifySettings
	shape?: Partial<Shape>
}) {
	const id = currentUserId()
	const name = id ? getName(id) : 'username'
	const user: Segment = { text: name, color: 'user' }
	const server: Place = {
		kind: 'server',
		guildName: 'Server',
		channelName: 'general',
	}
	const dm: Place = { kind: 'dm' }
	const idle = statusInfo('idle')
	return (
		<View style={{ gap: 8 }}>
			<ToastMock
				s={s}
				shape={shape}
				kind="message"
				segments={[user, ' messaged', ...placeSegments(server)]}
				subtitle={s.showPreview ? 'Did you see the new update? 👀' : undefined}
			/>
			<ToastMock
				s={s}
				shape={shape}
				kind="typing"
				segments={[user, ' is typing', ...placeSegments(dm)]}
			/>
			<ToastMock
				s={s}
				shape={shape}
				kind="status"
				status={idle}
				segments={[user, ' is now ', idle.label]}
			/>
		</View>
	)
}
