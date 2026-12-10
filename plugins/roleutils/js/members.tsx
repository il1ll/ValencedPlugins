import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { BottomSheet } from '@valenced/externals/gorhom'
import { lookupModule } from '@valenced/modules/finders'
import { withProps } from '@valenced/modules/finders/filters'
import { useEffect, useMemo, useState } from 'react'
import { Image, useWindowDimensions, View } from 'react-native'
import { openProfile, real, S } from './shared'

const D: any = Design
const KEY = 'com.coder.roleutils.members'

interface MemberEntry {
	id: string
	name: string
	username: string
	avatar?: string
}

function requestMembers(guildId: string, roleId: string) {
	try {
		const [module] = (lookupModule as any)(real(withProps<any>('requestMembersForRole')))
		module?.requestMembersForRole?.(guildId, roleId)
	} catch {}
}

function collect(guildId: string, roleId: string): MemberEntry[] {
	const members: any[] = S.GuildMemberStore?.getMembers?.(guildId) ?? []
	const list: MemberEntry[] = []
	for (const member of members) {
		if (!Array.isArray(member?.roles) || !member.roles.includes(roleId)) continue
		const user = S.UserStore?.getUser?.(member.userId)
		const username = user?.username ?? member.userId
		let avatar: string | undefined
		try {
			avatar = user?.getAvatarURL?.(guildId, 64) ?? undefined
		} catch {}
		list.push({
			id: member.userId,
			name: member.nick || user?.globalName || username,
			username,
			avatar,
		})
	}
	return list.sort((a, b) => a.name.localeCompare(b.name))
}

function useRoleMembers(guildId: string, roleId: string) {
	const [tick, setTick] = useState(0)
	useEffect(() => {
		requestMembers(guildId, roleId)
		const store = S.GuildMemberStore
		const listener = () => setTick(value => value + 1)
		store?.addChangeListener?.(listener)
		return () => store?.removeChangeListener?.(listener)
	}, [guildId, roleId])
	return useMemo(() => collect(guildId, roleId), [guildId, roleId, tick])
}

function MembersSheet({ guildId, roleId }: { guildId: string; roleId: string }) {
	const { height } = useWindowDimensions()
	const [query, setQuery] = useState('')
	const members = useRoleMembers(guildId, roleId)
	const role = S.GuildRoleStore?.getRole?.(guildId, roleId)
	const roleName: string = role?.name ?? 'Role'
	const filter = query.trim().toLowerCase()
	const shown = filter
		? members.filter(
				member =>
					member.name.toLowerCase().includes(filter) ||
					member.username.toLowerCase().includes(filter),
			)
		: members

	return (
		<D.ActionSheet
			startExpanded
			scrollable
			startHeight={Math.round(height * 0.75)}
			maxHeight={Math.round(height * 0.92)}
			header={
				<D.BottomSheetTitleHeader
					title={roleName}
					subtitle={`${members.length} member${members.length === 1 ? '' : 's'}`}
				/>
			}
		>
			<View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
				<D.TextInput
					value={query}
					onChange={setQuery}
					placeholder="Search members"
					maxLength={100}
				/>
			</View>
			<BottomSheet.BottomSheetScrollView
				keyboardShouldPersistTaps="handled"
				contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
			>
				{shown.length > 0 ? (
					<D.TableRowGroup>
						{shown.map(member => (
							<D.TableRow
								key={member.id}
								label={member.name}
								subLabel={member.username}
								labelLineClamp={1}
								subLabelLineClamp={1}
								arrow
								icon={
									member.avatar ? (
										<Image
											source={{ uri: member.avatar }}
											style={{ width: 32, height: 32, borderRadius: 16 }}
										/>
									) : undefined
								}
								onPress={() => {
									ActionSheetActionCreators.hideActionSheet(KEY)
									setTimeout(() => openProfile(member.id, guildId), 250)
								}}
							/>
						))}
					</D.TableRowGroup>
				) : (
					<D.Text
						variant="text-sm/medium"
						color="text-muted"
						style={{ textAlign: 'center', paddingVertical: 24 }}
					>
						{filter ? 'No members match your search.' : 'Loading members…'}
					</D.Text>
				)}
			</BottomSheet.BottomSheetScrollView>
		</D.ActionSheet>
	)
}

export function openRoleMembers(guildId: string, roleId: string) {
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: MembersSheet }),
		KEY,
		{ guildId, roleId },
		'stack',
	)
}
