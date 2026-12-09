import { getAssetIdByName } from '@valenced/assets'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import {
	ActionSheetActionCreators,
	AlertActionCreators,
} from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { Stores } from '@valenced/discord/flux'
import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { after, before, instead } from '@valenced/patcher'
import { afterJSX } from '@valenced/react/jsx-runtime'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import { findInReactFiber } from '@valenced/utils/react'
import { cloneElement, createElement, useEffect } from 'react'
import { Image } from 'react-native'
import SettingsPage from './settings'
import {
	bindStorage,
	defaults,
	isRunning,
	settings,
	start,
	stop,
	toast,
} from './shared'
import type { DiscordModules } from '@valenced/discord/types'
import type { FC, ReactElement, ReactNode } from 'react'
import type { Settings } from './shared'

const D: any = Design
const ALERT = 'MESSAGE_CLEANER_CONFIRM'

type Element = ReactElement<{
	children?: ReactNode
	label?: unknown
	cleanerRow?: boolean
}>

let useDanger: (() => { icon: { tintColor: any } }) | undefined

function dangerIcon(name: string): DiscordModules.Components.BaseIconImage {
	return props => {
		useDanger ??= Design.createStyles({
			icon: { tintColor: Tokens.default.colors.ICON_FEEDBACK_CRITICAL },
		})
		const tint = useDanger().icon.tintColor
		const Icon = lookupGeneratedIconComponent(name)
		if (Icon)
			return (
				<Icon
					{...props}
					color={tint}
					style={[props.style, { tintColor: tint }]}
				/>
			)
		return (
			<Image
				{...props}
				source={getAssetIdByName(name)!}
				style={[{ width: 24, height: 24 }, props.style, { tintColor: tint }]}
			/>
		)
	}
}

const DangerTrashIcon = dangerIcon('TrashIcon')
const DangerStopIcon = dangerIcon('XSmallIcon')

function speedText() {
	const s = settings()
	const max = Math.round(s.delay * (1 + s.variation / 100) * 10) / 10
	return `every ${s.delay}–${max} seconds`
}

function ageText() {
	const s = settings()
	return s.olderOnly
		? ` that are older than ${s.olderDays} day${s.olderDays === 1 ? '' : 's'}`
		: ''
}

function confirm(title: string, content: string, run: () => void) {
	const { AlertModal, Button, Stack } = D
	const close = () => AlertActionCreators.dismissAlert(ALERT)
	AlertActionCreators.openAlert(
		ALERT,
		<AlertModal
			title={title}
			content={content}
			actions={
				<Stack spacing={8}>
					<Button
						text="Start Deleting"
						variant="destructive"
						onPress={() => {
							close()
							run()
						}}
					/>
					<Button text="Cancel" variant="secondary" onPress={close} />
				</Stack>
			}
		/>,
	)
}

function confirmBefore(channelId: string, message: any) {
	const s = settings()
	confirm(
		'Delete Your Messages?',
		`Every message you sent here${s.includeHeld ? ', starting with this one and' : ''} before this point${ageText()} will be deleted one by one, ${speedText()}. This can't be undone. You can stop it any time from the long-press menu or the plugin settings.`,
		() => void start(channelId, message),
	)
}

function confirmAll(channelId: string, name: string) {
	confirm(
		'Delete All Your Messages?',
		`Every message you sent in ${name}${ageText()} will be deleted one by one, ${speedText()}. This can't be undone. You can stop it any time from the long-press menu or the plugin settings.`,
		() => void start(channelId, null),
	)
}

function channelLabel(channel: any) {
	if (channel?.name) return channel.guild_id ? `#${channel.name}` : channel.name
	const ids: string[] = Array.isArray(channel?.recipients)
		? channel.recipients
		: []
	const names = ids
		.map(id => {
			const user = (Stores as any).UserStore?.getUser?.(id)
			return user?.globalName || user?.username
		})
		.filter(Boolean)
	return names.join(', ') || 'this chat'
}

const LABELS = ['Delete All My Messages', 'Stop Deleting Messages']

const isRowGroup = (element: any) => {
	const type = element?.type
	if (!type) return false
	return (
		type === D.ActionSheetRow?.Group ||
		type === D.TableRowGroup ||
		/RowGroup/.test(type.displayName ?? type.name ?? '')
	)
}

const isRowGroupArray = (node: any) =>
	Array.isArray(node) && node[0]?.type?.name === 'ActionSheetRowGroup'

function hasRow(element: unknown): boolean {
	if (!element || typeof element !== 'object') return false
	if (Array.isArray(element)) return element.some(hasRow)
	const { props } = element as Element
	if (props?.cleanerRow) return true
	const label = props?.label
	if (typeof label === 'string' && LABELS.includes(label)) return true
	return hasRow(props?.children)
}

function findActionSheet(element: unknown): Element | undefined {
	if (!element || typeof element !== 'object') return
	if (Array.isArray(element)) {
		for (const child of element) {
			const found = findActionSheet(child)
			if (found) return found
		}
		return
	}
	const { type, props } = element as Element
	if (type === D.ActionSheet) return element as Element
	return findActionSheet(props?.children)
}

function addRow(tree: unknown, row: ReactNode) {
	const sheet = findActionSheet(tree)
	if (!sheet || hasRow(sheet)) return
	const groups = [sheet.props.children].flat().filter(Boolean) as any[]
	for (let i = groups.length - 1; i >= 0; i--) {
		const group = groups[i]
		if (!isRowGroup(group)) continue
		const rows = [group.props.children].flat().filter(Boolean) as ReactNode[]
		groups[i] = cloneElement(group, { children: [...rows, row] })
		sheet.props.children = groups
		return
	}
	groups.push(
		<D.ActionSheetRow.Group key="message-cleaner-group">
			{row}
		</D.ActionSheetRow.Group>,
	)
	sheet.props.children = groups
}

interface DeleteRowProps {
	id: string
	name: string
	onClose?: () => void
	cleanerRow?: boolean
}

function DeleteRow({ id, name, onClose }: DeleteRowProps) {
	const { ActionSheetRow } = D
	const run = (action: () => void) => {
		if (onClose) onClose()
		else ActionSheetActionCreators.hideActionSheet()
		action()
	}
	if (isRunning())
		return (
			<ActionSheetRow
				key="message-cleaner"
				label="Stop Deleting Messages"
				variant="danger"
				icon={<TableRowAssetIcon IconComponent={DangerStopIcon} />}
				onPress={() =>
					run(() => {
						stop()
						toast('Stopping...')
					})
				}
			/>
		)
	return (
		<ActionSheetRow
			key="message-cleaner"
			label="Delete All My Messages"
			variant="danger"
			icon={<TableRowAssetIcon IconComponent={DangerTrashIcon} />}
			onPress={() => run(() => confirmAll(id, name))}
		/>
	)
}

interface ChannelSheetProps {
	channel?: any
	onClose?: () => void
}

interface Target {
	id: string
	name: string
	onClose?: () => void
}

type ChannelSheet = FC<ChannelSheetProps>

let scope: Target | undefined

function resolveChannel(channel: any) {
	if (!channel?.id) return channel
	return (Stores as any).ChannelStore?.getChannel?.(channel.id) ?? channel
}

function targetOf(props: ChannelSheetProps | undefined): Target | undefined {
	const channel = resolveChannel(props?.channel)
	if (!channel?.id) return
	return {
		id: channel.id,
		name: channelLabel(channel),
		onClose: props?.onClose,
	}
}

function deleteRow(target: Target) {
	return (
		<DeleteRow
			key="message-cleaner"
			cleanerRow
			id={target.id}
			name={target.name}
			onClose={target.onClose}
		/>
	)
}

function patchChannelSheet(cleanup: (fn: () => void) => void, logger: any) {
	const wrappers = new WeakMap<ChannelSheet, ChannelSheet>()

	const wrap = (Inner: ChannelSheet) => {
		let Wrapper = wrappers.get(Inner)
		if (!Wrapper) {
			Wrapper = (props: ChannelSheetProps) => {
				const previous = scope
				const target = targetOf(props)
				scope = target ?? previous
				try {
					const tree = Inner(props) as Element
					if (target) addRow(tree, deleteRow(target))
					return tree
				} finally {
					scope = previous
				}
			}
			Object.defineProperty(Wrapper, 'name', { value: Inner.name })
			wrappers.set(Inner, Wrapper)
		}
		return Wrapper
	}

	cleanup(
		afterJSX(D.ActionSheet as any, (element: any) => {
			const target = scope
			if (!target) return element
			try {
				addRow(element, deleteRow(target))
			} catch (error) {
				logger.error('Failed to add Delete All My Messages', error)
			}
			return element
		}),
	)

	cleanup(
		getModules(
			withName<ChannelSheet>('ChannelLongPressActionSheet'),
			mod => {
				const module = mod as { default: ChannelSheet }
				cleanup(
					instead(module, 'default', (args, Sheet) => {
						const tree = Reflect.apply(Sheet, undefined, args) as Element | null
						const Inner = tree?.type
						if (
							typeof Inner !== 'function' ||
							/^class\s/.test(Function.prototype.toString.call(Inner))
						)
							return tree
						return createElement(wrap(Inner as ChannelSheet) as any, {
							...tree!.props,
							key: tree!.key ?? undefined,
						})
					}),
				)
			},
			{ returnNamespace: true },
		),
	)
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage, logger }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		const active = new Set<() => void>()
		cleanup(() => {
			for (const unpatch of active) unpatch()
			active.clear()
			stop()
			bindStorage(undefined)
		})

		cleanup(
			getModules(
				withProps<any>('openLazy', 'hideActionSheet'),
				LazyActionSheet => {
					cleanup(
						before(LazyActionSheet, 'openLazy', (args: any) => {
							const [component, key, props] = args
							if (key !== 'MessageLongPressActionSheet') return args
							const message = props?.message
							const channelId: string | undefined =
								message?.channel_id ?? props?.channel?.id
							if (
								!message ||
								!channelId ||
								typeof component?.then !== 'function'
							)
								return args

							component.then((instance: any) => {
								const unpatch = after(instance, 'default', (tree: any) => {
									useEffect(
										() => () => {
											unpatch()
											active.delete(unpatch)
										},
										[],
									)
									const groups = findInReactFiber(tree, isRowGroupArray) as
										| any[]
										| undefined
									const children = groups?.[groups.length - 1]?.props?.children
									if (!Array.isArray(children)) return tree
									const Row = children[0]?.type ?? D.ActionSheetRow
									const hide = () => LazyActionSheet.hideActionSheet()
									if (isRunning()) children.push(stopRow(hide))
									else
										children.push(
											<Row
												key="message-cleaner"
												label="Delete My Messages Before This"
												variant="danger"
												icon={
													<TableRowAssetIcon IconComponent={DangerTrashIcon} />
												}
												onPress={() => {
													hide()
													confirmBefore(channelId, message)
												}}
											/>,
										)
									return tree
								})
								active.add(unpatch)
							})
							return args
						}),
					)
				},
			),
		)

		patchChannelSheet(cleanup, logger)
	},
	SettingsComponent: SettingsPage,
})

function stopRow(onDone: () => void) {
	const { ActionSheetRow } = D
	return (
		<ActionSheetRow
			key="message-cleaner"
			label="Stop Deleting Messages"
			variant="danger"
			icon={<TableRowAssetIcon IconComponent={DangerStopIcon} />}
			onPress={() => {
				onDone()
				stop()
				toast('Stopping...')
			}}
		/>
	)
}
