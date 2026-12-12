import type { ToastIconSide, ToastPosition } from './toasts'

export interface ToastColors {
	user: string
	server: string
	channel: string
	place: string
}

export type ColorKey = keyof ToastColors
export type IconStyle = 'avatar' | 'glyph'
export type DurationKey =
	| 'privateDuration'
	| 'serverDuration'
	| 'statusDuration'
	| 'typingDuration'
	| 'removalDuration'

export interface UserNotifySettings {
	trackFriends: boolean
	userIds: string[]
	notifyMessages: boolean
	notifyTyping: boolean
	notifyStatus: boolean
	notifyFriendRemoved: boolean
	notifyServerRemoved: boolean
	notifyGroupRemoved: boolean
	showPreview: boolean
	groupMessages: boolean
	quietInOpenChat: boolean
	privateDuration: number
	serverDuration: number
	statusDuration: number
	typingDuration: number
	removalDuration: number
	sticky: boolean
	keepOnPress: boolean
	maxToasts: number
	position: ToastPosition
	iconStyle: IconStyle
	iconSide: ToastIconSide
	accentStripe: boolean
	colors: ToastColors
}

export const defaults: UserNotifySettings = {
	trackFriends: true,
	userIds: [],
	notifyMessages: true,
	notifyTyping: true,
	notifyStatus: true,
	notifyFriendRemoved: true,
	notifyServerRemoved: true,
	notifyGroupRemoved: true,
	showPreview: true,
	groupMessages: true,
	quietInOpenChat: true,
	privateDuration: 2,
	serverDuration: 3,
	statusDuration: 2,
	typingDuration: 4,
	removalDuration: 5,
	sticky: false,
	keepOnPress: false,
	maxToasts: 1,
	position: 'top',
	iconStyle: 'avatar',
	iconSide: 'left',
	accentStripe: true,
	colors: {
		user: '#00A8FC',
		server: '#F0B232',
		channel: '#23A55A',
		place: '#EB459E',
	},
}

export const MIN_TOASTS = 1
export const MAX_TOASTS = 5
export const MIN_DURATION = 1
export const MAX_DURATION = 10
export const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const PRESET_COLORS = [
	'#00A8FC',
	'#5865F2',
	'#9B84EE',
	'#EB459E',
	'#F23F43',
	'#F0B232',
	'#23A55A',
	'#FFFFFF',
]

function clampToasts(value: unknown) {
	const number = Math.round(Number(value))
	if (!Number.isFinite(number)) return defaults.maxToasts
	return Math.min(MAX_TOASTS, Math.max(MIN_TOASTS, number))
}

let read: () => UserNotifySettings = () => defaults

export const settings = () => read()

export function bindSettings(
	source: (() => Partial<UserNotifySettings> | undefined) | undefined,
) {
	read = source
		? () => {
				const stored = source() ?? {}
				return {
					...defaults,
					...stored,
					colors: { ...defaults.colors, ...(stored.colors ?? {}) },
					iconStyle: stored.iconStyle === 'glyph' ? 'glyph' : 'avatar',
					maxToasts: clampToasts(stored.maxToasts),
				}
			}
		: () => defaults
}

export function getColor(key: ColorKey, colors?: Partial<ToastColors>) {
	const color = (colors ?? settings().colors)?.[key]
	return typeof color === 'string' && HEX_COLOR.test(color)
		? color
		: defaults.colors[key]
}

export function durationMs(key: DurationKey) {
	const current = settings()
	if (current.sticky) return 0
	const seconds = Number(current[key])
	return (
		(Number.isFinite(seconds) && seconds > 0 ? seconds : defaults[key]) * 1000
	)
}
