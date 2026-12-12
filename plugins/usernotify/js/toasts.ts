import type { ComponentType, ReactNode } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'

export type ToastPosition = 'top' | 'bottom'
export type ToastIconSide = 'left' | 'right'
export type ToastVariant =
	| 'default'
	| 'success'
	| 'critical'
	| 'warning'
	| 'info'

export interface ToastIconEntity {
	type: string
	unicode?: string
	src?: string
	alt?: string
}

export interface ToastInput {
	key?: string
	content: ReactNode
	subtitle?: ReactNode
	icon?: number | (() => ReactNode)
	iconEntity?: ToastIconEntity
	IconComponent?: ComponentType<any>
	iconColor?: string
	recolorLegacyIcon?: boolean
	secondIcon?: number | (() => ReactNode)
	secondIconEntity?: ToastIconEntity
	SecondIconComponent?: ComponentType<any>
	secondIconColor?: string
	iconSide?: ToastIconSide
	variant?: ToastVariant
	containerStyle?: StyleProp<ViewStyle>
	duration?: number
	position?: ToastPosition
	onDismiss?: () => void
	onPress?: (id: string) => void
	closeOnPress?: boolean
}

export interface ToastEntry extends ToastInput {
	id: string
	key: string
	variant: ToastVariant
	durationMs: number
	position: ToastPosition
	createdAt: number
}

export interface ToastApiSettings {
	position: ToastPosition
	maxVisible: number
	durationMode: 'toast' | 'default' | 'override'
	defaultDurationMs: number
	overrideDurationMs: number
	minDurationMs: number
	maxDurationMs: number
	radius: number
	paddingY: number
	paddingX: number
	gap: number
	borderWidth: number
	shadow: boolean
	maxWidth: number
	iconSize: number
	iconSide: ToastIconSide
	showSecondIcon: boolean
	lineClamp: number
	textVariant: string
	textSize: number
	textColor: string
	fontFamily: string
	backgroundColor: string
	borderColor: string
	showSubtitle: boolean
	subtitleVariant: string
	overrideDiscordToasts: boolean
}

export interface ToastApi {
	show(input: ToastInput | string): string
	update(id: string, patch: Partial<ToastInput>): boolean
	close(id?: string): void
	closeAll(): void
	pop(): void
	list(): ToastEntry[]
	subscribe(cb: () => void): () => void
	settings: {
		get(): ToastApiSettings
		set(patch: Partial<ToastApiSettings>): void
		reset(): void
		subscribe(cb: () => void): () => void
	}
}

declare module '@valenced/plugins/types' {
	interface PluginApi {
		toasts: ToastApi
	}
	interface UnscopedPluginApi {
		toasts: ToastApi
	}
}

let current: ToastApi | undefined

export const setToasts = (api: ToastApi | undefined) => {
	current = api
}

export const toasts = (): ToastApi | undefined => current
