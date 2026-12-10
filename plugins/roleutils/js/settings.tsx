import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { ScrollView, View } from 'react-native'
import { defaults, save, useSettings } from './shared'

const D: any = Design

export default function SettingsPage() {
	const { TableRowGroup, TableSwitchRow, TableRow } = D
	const s = useSettings()

	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<View style={{ gap: 24, paddingTop: 16 }}>
					<TableRowGroup
						title="Role Members"
						description="In Server Settings → Roles → a role → Members, tap anyone's name or avatar to open their profile."
					>
						<TableSwitchRow
							label="Tap to Open Profile"
							subLabel="Open a member's profile from a role's member list"
							icon={<TableRowAssetIcon name="UserIcon" />}
							value={s.memberTap}
							onValueChange={(memberTap: boolean) => save({ memberTap })}
						/>
					</TableRowGroup>

					<TableRowGroup
						title="Profile Roles"
						description="On someone's profile, long-press one of their roles to see everyone who has it. A normal tap still copies the role ID."
					>
						<TableSwitchRow
							label="Long-Press for Role Members"
							subLabel="List everyone with that role, with search"
							icon={<TableRowAssetIcon name="GroupIcon" />}
							value={s.roleLongPress}
							onValueChange={(roleLongPress: boolean) => save({ roleLongPress })}
						/>
					</TableRowGroup>

					<TableRowGroup>
						<TableRow
							label="Reset to Defaults"
							icon={<TableRowAssetIcon name="RetryIcon" />}
							onPress={() => save({ ...defaults })}
						/>
					</TableRowGroup>
				</View>
			</ScrollView>
		</Page>
	)
}
