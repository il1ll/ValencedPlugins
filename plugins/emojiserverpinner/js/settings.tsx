import { getAssetIdByName } from '@valenced/assets'
import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { BottomSheet } from '@valenced/externals/gorhom'
import { useState } from 'react'
import { Image, ScrollView, useWindowDimensions, View as RNView } from 'react-native'
import { guildName, S, save, settings, useSettings } from './shared'
import type { Settings } from './shared'

const D: any = Design
const ADD_KEY = 'com.coder.emojiserverpinner.add'

type ListKey = 'emojiPins' | 'stickerPins'

function iconUrl(id: string): string | null {
	const guild = S.GuildStore?.getGuild?.(id)
	if (!guild?.icon) return null
	return `https://cdn.discordapp.com/icons/${id}/${guild.icon}.png?size=64`
}

function GuildIcon({ id }: { id: string }) {
	const uri = iconUrl(id)
	if (!uri) return <TableRowAssetIcon name="ServerIcon" />
	return <Image source={{ uri }} style={{ width: 32, height: 32, borderRadius: 10 }} />
}

function move(key: ListKey, from: number, to: number) {
	const list = [...(settings()[key] ?? [])]
	if (to < 0 || to >= list.length) return
	const [item] = list.splice(from, 1)
	list.splice(to, 0, item!)
	void save({ [key]: list } as Partial<Settings>)
}

function remove(key: ListKey, id: string) {
	void save({ [key]: (settings()[key] ?? []).filter(item => item !== id) } as Partial<Settings>)
}

function AddSheet({ listKey }: { listKey: ListKey }) {
	const { height } = useWindowDimensions()
	const current = useSettings()[listKey] ?? []
	const [query, setQuery] = useState('')
	const guilds: any[] = Object.values(S.GuildStore?.getGuilds?.() ?? {})
	const filter = query.trim().toLowerCase()
	const shown = guilds
		.filter(guild => !current.includes(guild.id))
		.filter(guild => !filter || String(guild.name).toLowerCase().includes(filter))
		.sort((a, b) => String(a.name).localeCompare(String(b.name)))
	return (
		<D.ActionSheet startExpanded scrollable startHeight={Math.round(height * 0.75)} maxHeight={Math.round(height * 0.9)}>
			<D.BottomSheetTitleHeader title="Pin a Server" />
			<RNView style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
				<D.TextInput value={query} onChange={setQuery} placeholder="Search servers" />
			</RNView>
			<BottomSheet.BottomSheetScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}>
				<D.TableRowGroup>
					{shown.map(guild => (
						<D.TableRow
							key={guild.id}
							label={guild.name}
							labelLineClamp={1}
							icon={<GuildIcon id={guild.id} />}
							onPress={() => {
								void save({ [listKey]: [...(settings()[listKey] ?? []), guild.id] } as Partial<Settings>)
								ActionSheetActionCreators.hideActionSheet(ADD_KEY)
							}}
						/>
					))}
				</D.TableRowGroup>
			</BottomSheet.BottomSheetScrollView>
		</D.ActionSheet>
	)
}

function openAdd(listKey: ListKey) {
	ActionSheetActionCreators.openLazy(Promise.resolve({ default: AddSheet }), ADD_KEY, { listKey })
}

function PinList({ title, listKey, description }: { title: string; listKey: ListKey; description: string }) {
	const { TableRowGroup, TableRow, IconButton } = D
	const pins = useSettings()[listKey] ?? []
	return (
		<TableRowGroup title={`${title} (${pins.length})`} description={description}>
			{pins.map((id, index) => (
				<TableRow
					key={id}
					label={guildName(id)}
					labelLineClamp={1}
					subLabel={`#${index + 1}`}
					icon={<GuildIcon id={id} />}
					trailing={
						<RNView style={{ flexDirection: 'row', gap: 6 }}>
							<IconButton
								icon={getAssetIdByName('ArrowSmallUpIcon') ?? getAssetIdByName('ChevronSmallUpIcon')}
								variant="secondary"
								size="sm"
								accessibilityLabel="Move up"
								disabled={index === 0}
								onPress={() => move(listKey, index, index - 1)}
							/>
							<IconButton
								icon={getAssetIdByName('ArrowSmallDownIcon') ?? getAssetIdByName('ChevronSmallDownIcon')}
								variant="secondary"
								size="sm"
								accessibilityLabel="Move down"
								disabled={index === pins.length - 1}
								onPress={() => move(listKey, index, index + 1)}
							/>
							<IconButton
								icon={getAssetIdByName('XSmallIcon')}
								variant="secondary"
								size="sm"
								accessibilityLabel="Unpin"
								onPress={() => remove(listKey, id)}
							/>
						</RNView>
					}
				/>
			))}
			<TableRow
				label="Pin a Server"
				icon={<TableRowAssetIcon name="PlusSmallIcon" />}
				arrow
				onPress={() => openAdd(listKey)}
			/>
		</TableRowGroup>
	)
}

export default function SettingsPage() {
	const { TableRowGroup, TableSwitchRow } = D
	const s = useSettings()
	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<RNView style={{ gap: 24, paddingTop: 16 }}>
					<TableRowGroup
						title="How It Works"
						description="Long-press a server icon at the bottom of the emoji or sticker picker to pin or unpin it. Pinned servers come first and show a pin mark."
					>
						<TableSwitchRow
							label="Separate Emoji and Sticker Pins"
							subLabel="Off: one list for both. On: each picker has its own list."
							icon={<TableRowAssetIcon name="PinIcon" />}
							value={s.separate}
							onValueChange={(separate: boolean) => {
								const patch: Partial<Settings> = { separate }
								if (separate && !(s.stickerPins ?? []).length) patch.stickerPins = [...(s.emojiPins ?? [])]
								void save(patch)
							}}
						/>
					</TableRowGroup>
					{s.separate ? (
						<>
							<PinList title="Emoji Pins" listKey="emojiPins" description="Order used in the emoji picker." />
							<PinList title="Sticker Pins" listKey="stickerPins" description="Order used in the sticker picker." />
						</>
					) : (
						<PinList title="Pinned Servers" listKey="emojiPins" description="Order used in both the emoji and sticker pickers." />
					)}
				</RNView>
			</ScrollView>
		</Page>
	)
}
