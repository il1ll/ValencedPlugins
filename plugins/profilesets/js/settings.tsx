import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { ActionSheetActionCreators, AlertActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { Image, ScrollView, View as RNView } from 'react-native'
import { exportBackup, importBackup, importFromPc } from './backup'
import { deleteData, saveSets, sets, toast, useSets } from './shared'
import type { ProfileSet } from './shared'

const D: any = Design
const EDIT_KEY = 'com.coder.profilesets.edit'
const ALERT = 'com.coder.profilesets.settings.alert'

function errorText(error: unknown) {
	return error instanceof Error ? error.message : 'Something went wrong.'
}

function confirmDelete(set: ProfileSet, then: () => void) {
	const { AlertModal, Button, Stack } = D
	const close = () => AlertActionCreators.dismissAlert(ALERT)
	AlertActionCreators.openAlert(
		ALERT,
		<AlertModal
			title="Delete This Set?"
			content={`"${set.name}" will be deleted from this device.`}
			actions={
				<Stack spacing={8}>
					<Button
						text="Delete"
						variant="destructive"
						onPress={async () => {
							close()
							await deleteData(set.id)
							await saveSets(sets().filter(item => item.id !== set.id))
							then()
						}}
					/>
					<Button text="Cancel" variant="secondary" onPress={close} />
				</Stack>
			}
		/>,
	)
}

function EditSheet({ id }: { id: string }) {
	const set = useSets().find(item => item.id === id)
	const [name, setName] = useState(set?.name ?? '')
	if (!set) return null
	const close = () => ActionSheetActionCreators.hideActionSheet(EDIT_KEY)
	return (
		<D.ActionSheet>
			<D.BottomSheetTitleHeader title={set.name} />
			<RNView style={{ padding: 16, gap: 12 }}>
				<D.TextInput label="Name" value={name} onChange={setName} maxLength={60} />
				<D.Button
					text="Save Name"
					variant="primary"
					disabled={!name.trim() || name.trim() === set.name}
					onPress={async () => {
						await saveSets(sets().map(item => (item.id === id ? { ...item, name: name.trim() } : item)))
						close()
					}}
				/>
				<D.Button text="Delete Set" variant="destructive" onPress={() => confirmDelete(set, close)} />
			</RNView>
		</D.ActionSheet>
	)
}

function openEdit(id: string) {
	ActionSheetActionCreators.openLazy(Promise.resolve({ default: EditSheet }), EDIT_KEY, { id })
}

export default function SettingsPage() {
	const { TableRowGroup, TableRow } = D
	const all = [...useSets()].sort((a, b) => a.createdAt - b.createdAt)
	const [busy, setBusy] = useState<string | null>(null)

	async function run(label: string, task: () => Promise<string | null>) {
		setBusy(label)
		try {
			const message = await task()
			if (message) toast(message)
		} catch (error) {
			toast(errorText(error), true)
		} finally {
			setBusy(null)
		}
	}

	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<RNView style={{ gap: 24, paddingTop: 16 }}>
					<TableRowGroup
						title={`Your Sets (${all.length})`}
						description="Open Edit Profile and tap the Profile Sets button next to Save to load or save a set. Tap a set here to rename or delete it."
					>
						{all.length ? (
							all.map(set => (
								<TableRow
									key={set.id}
									label={set.name}
									subLabel={`${set.scope === 'guild' ? `Server · ${set.guildName ?? 'Server'}` : 'Main Profile'} · ${new Date(set.updatedAt).toLocaleDateString()}`}
									icon={
										set.thumb ? (
											<Image
												source={{ uri: set.thumb }}
												style={{ width: 32, height: 32, borderRadius: 16 }}
											/>
										) : (
											<TableRowAssetIcon name="UserIcon" />
										)
									}
									arrow
									onPress={() => openEdit(set.id)}
								/>
							))
						) : (
							<TableRow label="No sets yet" icon={<TableRowAssetIcon name="UserIcon" />} />
						)}
					</TableRowGroup>

					<TableRowGroup
						title="Backup"
						description="A ZIP with every set and all its images, saved in Download/Profile Sets."
					>
						<TableRow
							label={busy === 'export' ? 'Creating Backup…' : 'Export Backup (ZIP)'}
							icon={<TableRowAssetIcon name="UploadIcon" />}
							disabled={Boolean(busy)}
							onPress={() => void run('export', async () => `Saved to ${await exportBackup()}`)}
						/>
						<TableRow
							label={busy === 'import' ? 'Importing…' : 'Import Backup (ZIP)'}
							icon={<TableRowAssetIcon name="DownloadIcon" />}
							disabled={Boolean(busy)}
							onPress={() =>
								void run('import', async () => {
									const count = await importBackup()
									return count === null ? null : `Imported ${count} set${count === 1 ? '' : 's'}`
								})
							}
						/>
					</TableRowGroup>

					<TableRowGroup
						title="Import from PC"
						description="Import profiles exported from the Profile Sets plugin on desktop (a .json file). Exports from server profiles are detected by their file name."
					>
						<TableRow
							label={busy === 'pc' ? 'Importing…' : 'Import from PC'}
							icon={<TableRowAssetIcon name="ScreenIcon" />}
							disabled={Boolean(busy)}
							onPress={() =>
								void run('pc', async () => {
									const count = await importFromPc()
									return count === null ? null : `Imported ${count} profile${count === 1 ? '' : 's'}`
								})
							}
						/>
					</TableRowGroup>
				</RNView>
			</ScrollView>
		</Page>
	)
}
