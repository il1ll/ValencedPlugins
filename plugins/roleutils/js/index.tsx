import { getModules } from '@valenced/modules/finders'
import { withName, withProps } from '@valenced/modules/finders/filters'
import { beforeJSX } from '@valenced/react/jsx-runtime'
import { openRoleMembers } from './members'
import SettingsPage from './settings'
import {
	bindStorage,
	defaults,
	nameOf,
	openProfile,
	real,
	S,
	settings,
	watchProfileSheet,
} from './shared'
import type { Cleanup, Settings } from './shared'

const ROW_LABEL = 'DetailedGuildIdentityUser'

function patchMemberRows(cleanup: Cleanup) {
	cleanup(
		getModules(real(withProps<any>('TableRow', 'TableRowInner')), (mod: any) => {
			const TableRow = mod?.TableRow
			if (!TableRow) return
			const handlers = new Map<string, () => void>()
			cleanup(() => handlers.clear())
			cleanup(
				beforeJSX(TableRow, (args: any[]) => {
					if (!settings().memberTap) return args as any
					const props = args[1]
					const label = props?.label
					if (!props || props.onPress || nameOf(label?.type) !== ROW_LABEL) return args as any
					const userId = label.props?.user?.id
					if (typeof userId !== 'string') return args as any
					const guildId = label.props?.guildId
					const key = `${guildId ?? ''}:${userId}`
					let onPress = handlers.get(key)
					if (!onPress) {
						onPress = () => openProfile(userId, guildId)
						handlers.set(key, onPress)
					}
					return [args[0], { ...props, onPress }, ...args.slice(2)] as any
				}),
			)
		}),
	)
}

let card: { guildId: string; userId: string } | undefined

function clean(text: string) {
	return text.normalize('NFKC').replace(/\s+/g, ' ').trim()
}

function findRole(label: string) {
	if (!card) return
	const member = S.GuildMemberStore?.getMember?.(card.guildId, card.userId)
	const roles: string[] = Array.isArray(member?.roles) ? member.roles : []
	const wanted = clean(label)
	for (const roleId of roles) {
		const role = S.GuildRoleStore?.getRole?.(card.guildId, roleId)
		if (role?.name && clean(role.name) === wanted) return roleId
	}
	for (const roleId of roles) {
		const role = S.GuildRoleStore?.getRole?.(card.guildId, roleId)
		const name = role?.name ? clean(role.name) : ''
		if (name && (wanted.includes(name) || name.includes(wanted))) return roleId
	}
}

function patchRolePills(cleanup: Cleanup) {
	cleanup(
		getModules(real(withName<any>('UserProfileRolesCard')), (Card: any) => {
			cleanup(
				beforeJSX(Card, (args: any[]) => {
					const props = args[1]
					if (typeof props?.guildId === 'string' && typeof props?.userId === 'string')
						card = { guildId: props.guildId, userId: props.userId }
					return args as any
				}),
			)
		}),
	)

	cleanup(
		getModules(real(withProps<any>('PressableHighlight', 'PressableOpacity')), (mod: any) => {
			const handlers = new Map<string, () => void>()
			cleanup(() => handlers.clear())
			for (const Pressable of [mod?.PressableHighlight, mod?.PressableOpacity]) {
				if (!Pressable) continue
				cleanup(
					beforeJSX(Pressable, (args: any[]) => {
						if (!settings().roleLongPress) return args as any
						const props = args[1]
						const label = props?.accessibilityLabel
						if (!props || props.onLongPress || typeof props.onPress !== 'function') return args as any
						if (typeof label !== 'string' || typeof props.accessibilityHint !== 'string' || !card)
							return args as any
						const roleId = findRole(label)
						if (!roleId) return args as any
						const guildId = card.guildId
						const key = `${guildId}:${roleId}`
						let onLongPress = handlers.get(key)
						if (!onLongPress) {
							onLongPress = () => openRoleMembers(guildId, roleId)
							handlers.set(key, onLongPress)
						}
						return [args[0], { ...props, onLongPress }, ...args.slice(2)] as any
					}),
				)
			}
		}),
	)

	cleanup(() => {
		card = undefined
	})
}

export default plugin<{ jsonStorage: Settings }>({
	jsonStorage: { load: true, default: defaults },
	async start({ cleanup, jsonStorage }) {
		try {
			await jsonStorage.get()
		} catch {}
		bindStorage(jsonStorage)
		cleanup(() => bindStorage(undefined))
		watchProfileSheet(cleanup)
		patchMemberRows(cleanup)
		patchRolePills(cleanup)
	},
	SettingsComponent: SettingsPage,
})
