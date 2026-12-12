import { getAssetIdByName } from '@valenced/assets'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { getModules } from '@valenced/modules/finders'
import { allOf, withProps, withoutProps } from '@valenced/modules/finders/filters'
import {
	getInitializedModuleExports,
	isModuleInitialized,
	onAnyModuleInitialized,
} from '@valenced/modules/metro'
import { instead } from '@valenced/patcher'
import { beforeJSX, insteadJSX } from '@valenced/react/jsx-runtime'
import { cloneElement, createElement } from 'react'
import { Image, View as RNView } from 'react-native'
import SettingsPage from './settings'
import {
	bindStorage,
	defaults,
	onPinsChanged,
	pinsFor,
	reorder,
	S,
	togglePin,
	useSettings,
} from './shared'
import type { Kind, Settings } from './shared'

type Cleanup = (fn: () => unknown) => void
type AnyFn = (...args: any[]) => any

const real = (filter: any) => allOf(filter, withoutProps<any>('__pinnedServersProbe__')) as any

function componentName(value: any): string | undefined {
	return value?.displayName ?? value?.name ?? value?.type?.displayName ?? value?.type?.name
}

function findComponent(cleanup: Cleanup, name: string, found: (component: any) => void) {
	let done = false
	const check = (exports: any) => {
		if (done || !exports) return
		const candidate = exports.default
		if (candidate && componentName(candidate) === name) {
			done = true
			found(candidate)
		}
	}
	for (let id = 0; id < 60000 && !done; id++) {
		try {
			if (isModuleInitialized(id)) check(getInitializedModuleExports(id))
		} catch {}
	}
	if (!done) {
		const stop = onAnyModuleInitialized((_, exports) => {
			check(exports)
			if (done) stop()
		})
		cleanup(stop)
	}
}

const emojiCache = new WeakMap<object, { key: string; value: any[] }>()
const stickerCache = new WeakMap<object, { key: string; value: any[] }>()

function cached(cache: WeakMap<object, { key: string; value: any[] }>, list: any[], kind: Kind, idOf: (item: any) => string | undefined) {
	const pins = pinsFor(kind)
	const key = pins.join(',')
	const hit = cache.get(list)
	if (hit && hit.key === key) return hit.value
	const value = reorder(list, pins, idOf)
	cache.set(list, { key, value })
	return value
}

const emojiGuildId = (category: any) =>
	category?.type === 'GUILD' && typeof category.guild?.id === 'string' ? category.guild.id : undefined

const stickerGuildId = (category: any) =>
	category?.type === 'GUILD' && typeof category.id === 'string' ? category.id : undefined

let badgeStyles: (() => Record<string, any>) | undefined

function PinBadge() {
	badgeStyles ??= Design.createStyles({
		badge: {
			position: 'absolute',
			top: -2,
			right: -2,
			width: 16,
			height: 16,
			borderRadius: 8,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: Tokens.default.colors.BRAND_500 ?? Tokens.default.colors.BACKGROUND_BRAND,
			borderWidth: 2,
			borderColor: Tokens.default.colors.BACKGROUND_SECONDARY ?? Tokens.default.colors.BACKGROUND_BASE_LOW,
		},
	})
	const styles = badgeStyles()
	return (
		<RNView pointerEvents="none" style={styles.badge}>
			<Image source={getAssetIdByName('PinIcon')!} style={{ width: 9, height: 9, tintColor: '#ffffff' }} />
		</RNView>
	)
}

function pinnable(Item: any, kind: Kind, idOf: (category: any) => string | undefined): AnyFn | undefined {
	const Inner: AnyFn = typeof Item === 'function' ? Item : Item?.type
	if (typeof Inner !== 'function') return
	return function PinnableItem(props: any) {
		useSettings()
		const element = Inner(props)
		const guildId = idOf(props?.category)
		if (!guildId || !element?.props) return element
		const pinned = pinsFor(kind).includes(guildId)
		return cloneElement(
			element,
			{ onLongPress: () => void togglePin(kind, guildId), delayLongPress: 350 },
			createElement(RNView, null, element.props.children, pinned ? createElement(PinBadge) : null),
		)
	}
}

function patchItem(cleanup: Cleanup, Item: any, kind: Kind, idOf: (category: any) => string | undefined) {
	const Pinnable = pinnable(Item, kind, idOf)
	if (!Pinnable) return
	cleanup(insteadJSX(Item, (args: any[], jsx: AnyFn) => Reflect.apply(jsx, undefined, [Pinnable, ...args.slice(1)])) as any)
}

function patchPicker(cleanup: Cleanup, name: string) {
	findComponent(cleanup, name, Picker => {
		function PinAwarePicker(props: any) {
			const s = useSettings()
			const key = `${s.separate ? 1 : 0}|${(s.emojiPins ?? []).join(',')}|${(s.stickerPins ?? []).join(',')}`
			return createElement(Picker, { ...props, __pinKey: key })
		}
		cleanup(
			insteadJSX(Picker, (args: any[], jsx: AnyFn) => {
				if (args[1]?.__pinKey !== undefined) return Reflect.apply(jsx, undefined, args)
				return Reflect.apply(jsx, undefined, [PinAwarePicker, ...args.slice(1)])
			}) as any,
		)
	})
}

const stickerItems = new WeakMap<object, AnyFn>()

function patchStickerBar(cleanup: Cleanup) {
	findComponent(cleanup, 'ExpressionPickerCategories', Bar => {
		const wrappers = new WeakMap<AnyFn, AnyFn>()
		cleanup(
			beforeJSX(Bar, (args: any[]) => {
				const children = args[1]?.children
				const list = (Array.isArray(children) ? children : [children]).find(
					(child: any) => child?.props?.listId === 'sticker' && typeof child.props.renderItem === 'function',
				)
				if (!list) return args as any
				const render: AnyFn = list.props.renderItem
				let wrapped = wrappers.get(render)
				if (!wrapped) {
					wrapped = function (this: unknown, ...inner: unknown[]) {
						const element = Reflect.apply(render, this, inner)
						const type = element?.type
						if (!type || componentName(type) !== 'StickerCategoryItem') return element
						let Pinnable = stickerItems.get(type)
						if (!Pinnable) {
							Pinnable = pinnable(type, 'sticker', stickerGuildId)
							if (Pinnable) stickerItems.set(type, Pinnable)
						}
						return Pinnable ? createElement(Pinnable, { ...element.props, key: element.key }) : element
					}
					wrappers.set(render, wrapped)
				}
				const replaced = cloneElement(list, { renderItem: wrapped })
				const next = Array.isArray(children) ? children.map((child: any) => (child === list ? replaced : child)) : replaced
				return [args[0], { ...args[1], children: next }, ...args.slice(2)] as any
			}) as any,
		)
	})
}

function patchEmoji(cleanup: Cleanup) {
	for (const name of ['EmojiPickerCategories', 'EmojiPickerList']) {
		findComponent(cleanup, name, Component => {
			cleanup(
				beforeJSX(Component, (args: any[]) => {
					const categories = args[1]?.categories
					if (!Array.isArray(categories)) return args as any
					return [args[0], { ...args[1], categories: cached(emojiCache, categories, 'emoji', emojiGuildId) }, ...args.slice(2)] as any
				}) as any,
			)
		})
	}
	findComponent(cleanup, 'EmojiPickerCategoriesItem', Item => patchItem(cleanup, Item, 'emoji', emojiGuildId))
}

function patchStickers(cleanup: Cleanup) {
	for (const [props, key] of [
		[['useStickerPackCategories', 'useFilteredStickerPackCategories'], 'useStickerPackCategories'],
		[['useStickerCategories', 'preloadSticker'], 'useStickerCategories'],
	] as const) {
		cleanup(
			getModules(real(withProps<any>(...(props as unknown as [string, string]))), (mod: any) => {
				if (typeof mod?.[key] !== 'function') return
				cleanup(
					instead(mod, key, (args, fn) => {
						const result = Reflect.apply(fn as AnyFn, undefined, args)
						return Array.isArray(result) ? cached(stickerCache, result, 'sticker', stickerGuildId) : result
					}),
				)
			}),
		)
	}
}

function refreshPickers() {
	for (const name of ['EmojiStore', 'StickersStore']) {
		try {
			S[name]?.emitChange?.()
		} catch {}
	}
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		cleanup(() => bindStorage(undefined))
		cleanup(onPinsChanged(refreshPickers))
		patchEmoji(cleanup)
		patchStickers(cleanup)
		patchStickerBar(cleanup)
		patchPicker(cleanup, 'EmojiPicker')
		patchPicker(cleanup, 'StickerPicker')
	},
	SettingsComponent: SettingsPage,
})
