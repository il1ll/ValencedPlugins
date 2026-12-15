import { getAssetIdByName } from '@valenced/assets'
import { Image, Pressable, Text, View } from 'react-native'
import { durationMs, getColor, settings } from './config'
import {
	getAvatarUrl,
	getName,
	openAvatar,
	openChannel,
	openMessage,
	openProfile,
} from './discord'
import { swipeStyle } from './swipe'
import { toasts } from './toasts'
import type { ComponentType, ReactNode } from 'react'
import type { ColorKey, DurationKey, ToastColors } from './config'
import type { Place } from './discord'
import type { ToastIconSide, ToastInput, ToastVariant } from './toasts'

export type Segment = string | { text: string; color: ColorKey }

export type EventKind =
	| 'message'
	| 'typing'
	| 'status'
	| 'friend'
	| 'server'
	| 'group'

export interface StatusInfo {
	label: string
	variant: ToastVariant
	color: string
}

const STATUSES: Record<string, StatusInfo> = {
	online: {
		label: 'Online',
		variant: 'success',
		color: '#23A55A',
	},
	idle: { label: 'Idle', variant: 'warning', color: '#F0B232' },
	dnd: {
		label: 'Do Not Disturb',
		variant: 'critical',
		color: '#F23F43',
	},
	offline: {
		label: 'Offline',
		variant: 'default',
		color: '#80848E',
	},
}

export const statusInfo = (status: string) =>
	STATUSES[status === 'invisible' ? 'offline' : status] ?? STATUSES.offline

export const EVENTS: Record<
	EventKind,
	{ asset: string; variant: ToastVariant }
> = {
	message: { asset: 'ChatIcon', variant: 'info' },
	typing: { asset: 'PencilIcon', variant: 'default' },
	status: { asset: 'UserCircleIcon', variant: 'default' },
	friend: { asset: 'UserMinusIcon', variant: 'critical' },
	server: { asset: 'DoorExitIcon', variant: 'critical' },
	group: { asset: 'GroupIcon', variant: 'critical' },
}

export function Colored({
	segments,
	colors,
}: {
	segments: Segment[]
	colors?: Partial<ToastColors>
}) {
	return (
		<>
			{segments.map((segment, index) =>
				typeof segment === 'string' ? (
					segment
				) : (
					<Text
						key={index}
						style={{
							color: getColor(segment.color, colors),
							fontWeight: '700',
						}}
					>
						{segment.text}
					</Text>
				),
			)}
		</>
	)
}

export function placeSegments(place: Place): Segment[] {
	if (place.kind === 'server')
		return [
			' in ',
			{ text: place.guildName ?? 'server', color: 'server' },
			' ',
			{ text: `#${place.channelName ?? 'channel'}`, color: 'channel' },
		]
	return [
		' in ',
		{
			text: place.kind === 'group' ? place.channelName || 'group' : 'DM',
			color: 'place',
		},
	]
}

const pictureComponents = new Map<string, ComponentType<any>>()

function pictureComponent(uri: string): ComponentType<any> {
	const known = pictureComponents.get(uri)
	if (known) return known
	if (pictureComponents.size > 300) pictureComponents.clear()
	const Picture = ({ style }: { style?: any }) => {
		const size = Number(style?.width) || 24
		return (
			<Image
				source={{ uri }}
				style={{ width: size, height: size, borderRadius: size / 2 }}
			/>
		)
	}
	pictureComponents.set(uri, Picture)
	return Picture
}

const dotComponents = new Map<string, ComponentType<any>>()

function statusDot(color: string): ComponentType<any> {
	const known = dotComponents.get(color)
	if (known) return known
	const Dot = ({ style }: { style?: any }) => {
		const width = Number(style?.width) || 24
		const size = Math.max(10, Math.round(width * 0.55))
		return (
			<View style={{ width, alignItems: 'center', justifyContent: 'center' }}>
				<View
					style={{
						width: size,
						height: size,
						borderRadius: size / 2,
						backgroundColor: color,
					}}
				/>
			</View>
		)
	}
	dotComponents.set(color, Dot)
	return Dot
}

const glyphComponents = new Map<string, ComponentType<any>>()

function glyph(asset: string): ComponentType<any> {
	const known = glyphComponents.get(asset)
	if (known) return known
	const Glyph = ({ color, style }: { color?: string; style?: any }) => {
		const source = getAssetIdByName(asset)
		if (source === undefined) return null
		return (
			<Image
				source={source}
				style={[style, { tintColor: color }]}
				resizeMode="contain"
			/>
		)
	}
	glyphComponents.set(asset, Glyph)
	return Glyph
}

function TypingDots({ color }: { color: string }) {
	return (
		<View
			style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 24 }}
		>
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

const opposite = (side: ToastIconSide): ToastIconSide =>
	side === 'left' ? 'right' : 'left'

type Tap = (() => void) | undefined

function tappable(
	Component: ComponentType<any> | undefined,
	tap: Tap,
): ComponentType<any> | undefined {
	if (!Component || !tap) return Component
	return (props: any) => (
		<Pressable onPress={tap} hitSlop={6}>
			<Component {...props} />
		</Pressable>
	)
}

function tappableNode(
	render: (() => ReactNode) | undefined,
	tap: Tap,
): (() => ReactNode) | undefined {
	if (!render || !tap) return render
	return () => (
		<Pressable onPress={tap} hitSlop={6}>
			{render()}
		</Pressable>
	)
}

function withTaps(fields: Partial<ToastInput>, tap: Tap): Partial<ToastInput> {
	if (!tap) return fields
	return {
		...fields,
		IconComponent: tappable(fields.IconComponent, tap),
		SecondIconComponent: tappable(fields.SecondIconComponent, tap),
		secondIcon:
			typeof fields.secondIcon === 'function'
				? tappableNode(fields.secondIcon as () => ReactNode, tap)
				: fields.secondIcon,
	}
}

function iconFields(notice: Notice, accent: string): Partial<ToastInput> {
	const event = EVENTS[notice.kind]
	const style = settings().iconStyle
	const avatarSide = settings().iconSide
	const picture = notice.image
	const tint = notice.status?.color ?? accent

	if (style === 'glyph') {
		const asset = getAssetIdByName(event.asset)
		return {
			icon: typeof asset === 'number' ? asset : undefined,
			iconColor: tint,
			recolorLegacyIcon: true,
			SecondIconComponent: picture ? pictureComponent(picture) : undefined,
			iconSide: opposite(avatarSide),
		}
	}

	const second: Partial<ToastInput> = notice.status
		? { SecondIconComponent: statusDot(notice.status.color) }
		: notice.kind === 'typing'
			? { secondIcon: () => <TypingDots color={accent} /> }
			: { SecondIconComponent: glyph(event.asset), secondIconColor: tint }

	if (!picture)
		return {
			IconComponent: glyph(event.asset),
			iconColor: tint,
			iconSide: avatarSide,
		}

	return {
		IconComponent: pictureComponent(picture),
		...second,
		iconSide: avatarSide,
	}
}

export interface Notice {
	key: string
	kind: EventKind
	image?: string
	content: ReactNode
	subtitle?: ReactNode
	duration: DurationKey
	status?: StatusInfo
	variant?: ToastVariant
	onPress?: () => void
	onDismiss?: () => void
}

function failed(error: unknown) {
	toasts()?.show({
		content: error instanceof Error ? error.message : 'Could not open it',
		variant: 'critical',
		duration: 2500,
	})
}

function inputFor(notice: Notice): ToastInput {
	const current = settings()
	const accent =
		notice.status?.color ??
		(notice.variant === 'critical' ? '#F23F43' : getColor('user'))
	const press = notice.onPress
	const tap: Tap = press
		? () => {
				try {
					press()
				} catch (error) {
					failed(error)
				}
				if (!settings().keepOnPress) {
					const entry = findByKey(notice.key)
					if (entry) toasts()?.close(entry.id)
				}
			}
		: undefined
	return {
		key: notice.key,
		content: tap ? (
			<Text onPress={tap} suppressHighlighting>
				{notice.content}
			</Text>
		) : (
			notice.content
		),
		subtitle:
			tap && notice.subtitle != null ? (
				<Text onPress={tap} suppressHighlighting>
					{notice.subtitle}
				</Text>
			) : (
				notice.subtitle
			),
		variant:
			notice.variant ?? notice.status?.variant ?? EVENTS[notice.kind].variant,
		duration: durationMs(notice.duration),
		position: current.position,
		closeOnPress: press ? !current.keepOnPress : false,
		containerStyle: swipeStyle(
			notice.key,
			current.accentStripe
				? { borderLeftWidth: 4, borderLeftColor: accent }
				: undefined,
		),
		onPress: press
			? () => {
					try {
						press()
					} catch (error) {
						failed(error)
					}
				}
			: () => {},
		onDismiss: notice.onDismiss,
		...withTaps(iconFields(notice, accent), tap),
	}
}

const OWN_KEY = /^(chat|status|friend|server|group):/

function makeRoom() {
	const api = toasts()
	if (!api) return
	const own = api
		.list()
		.filter(entry => OWN_KEY.test(entry.key))
		.sort((a, b) => a.createdAt - b.createdAt)
	const extra = own.length - (settings().maxToasts - 1)
	for (let index = 0; index < extra; index++) api.close(own[index]!.id)
}

export function present(notice: Notice): string | undefined {
	const api = toasts()
	if (!api) return
	makeRoom()
	return api.show(inputFor(notice))
}

export function refresh(
	id: string,
	notice: Notice,
	restartTimer: boolean,
): boolean {
	const api = toasts()
	if (!api) return false
	const input = inputFor(notice)
	if (restartTimer && input.duration) {
		const entry = api.list().find(item => item.id === id)
		if (entry && entry.durationMs === input.duration) input.duration += 1
	}
	const { key: _key, ...patch } = input
	return api.update(id, patch)
}

export function showNotice(notice: Notice, restartTimer = true) {
	const existing = findByKey(notice.key)
	if (existing) refresh(existing.id, notice, restartTimer)
	else present(notice)
}

export function findByKey(key: string) {
	return toasts()
		?.list()
		.find(entry => entry.key === key)
}

export function closeWhere(test: (key: string) => boolean) {
	const api = toasts()
	if (!api) return
	for (const entry of api.list()) if (test(entry.key)) api.close(entry.id)
}

export const conversationKey = (userId: string, channelId: string) =>
	`chat:${userId}:${channelId}`

export const userSegment = (id: string): Segment => ({
	text: getName(id),
	color: 'user',
})

export function statusNotice(userId: string, status: string): Notice {
	const info = statusInfo(status)
	return {
		key: `status:${userId}`,
		image: getAvatarUrl(userId),
		kind: 'status',
		content: (
			<Colored segments={[userSegment(userId), ' is now ', info.label]} />
		),
		duration: 'statusDuration',
		status: info,
		onPress: () => openProfile(userId),
	}
}

export function typingNotice(
	userId: string,
	channelId: string,
	place: Place,
): Notice {
	return {
		key: conversationKey(userId, channelId),
		image: getAvatarUrl(userId),
		kind: 'typing',
		content: (
			<Colored
				segments={[userSegment(userId), ' is typing', ...placeSegments(place)]}
			/>
		),
		duration: 'typingDuration',
		onPress: () => openChannel(channelId),
	}
}

export function messageNotice(
	userId: string,
	channelId: string,
	place: Place,
	preview: string,
	count: number,
	messageId: string | undefined,
	onDismiss: () => void,
): Notice {
	const verb = count > 1 ? ` sent ${count} messages` : ' messaged'
	return {
		key: conversationKey(userId, channelId),
		image: getAvatarUrl(userId),
		kind: 'message',
		content: (
			<Colored
				segments={[userSegment(userId), verb, ...placeSegments(place)]}
			/>
		),
		subtitle: settings().showPreview && preview ? preview : undefined,
		duration: place.kind === 'server' ? 'serverDuration' : 'privateDuration',
		onPress: () =>
			messageId ? openMessage(channelId, messageId) : openChannel(channelId),
		onDismiss,
	}
}

export function friendRemovedNotice(userId: string): Notice {
	return {
		key: `friend:${userId}`,
		kind: 'friend',
		image: getAvatarUrl(userId),
		content: (
			<Colored segments={[userSegment(userId), ' removed you as a friend']} />
		),
		duration: 'removalDuration',
		variant: 'critical',
		onPress: () => openAvatar(userId),
	}
}

export interface PlaceInfo {
	id: string
	name: string
	icon?: string
}

export function serverRemovedNotice(guild: PlaceInfo): Notice {
	return {
		key: `server:${guild.id}`,
		kind: 'server',
		image: guild.icon,
		content: (
			<Colored
				segments={[
					'You were removed from ',
					{ text: guild.name, color: 'server' },
				]}
			/>
		),
		duration: 'removalDuration',
		variant: 'critical',
	}
}

export function groupRemovedNotice(group: PlaceInfo): Notice {
	return {
		key: `group:${group.id}`,
		kind: 'group',
		image: group.icon,
		content: (
			<Colored
				segments={[
					'You were removed from ',
					{ text: group.name, color: 'place' },
				]}
			/>
		),
		duration: 'removalDuration',
		variant: 'critical',
	}
}
