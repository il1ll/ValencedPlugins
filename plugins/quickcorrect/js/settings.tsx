import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { ScrollView, View as RNView } from 'react-native'
import { defaults, save, useSettings } from './shared'

const D: any = Design

export default function SettingsPage() {
	const { TableRowGroup, TableSwitchRow, TableRow, Text, Slider } = D
	const s = useSettings()
	const [dragging, setDragging] = useState<number | null>(null)
	const shown = dragging ?? s.minimum

	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<RNView style={{ gap: 24, paddingTop: 16 }}>
					<TableRowGroup
						title="Quick Correct"
						description="Made a typo? Send the right word with * next to it, like helo* or *hello. Instead of sending it, your last message in that chat gets the closest word fixed. Works with a few words too, like new york*."
					>
						<TableSwitchRow
							label="Enabled"
							icon={<TableRowAssetIcon name="PencilIcon" />}
							value={s.enabled}
							onValueChange={(enabled: boolean) => save({ enabled })}
						/>
						<TableSwitchRow
							label="Star After the Word"
							subLabel="helo*"
							icon={<TableRowAssetIcon name="ArrowSmallRightIcon" />}
							value={s.after}
							disabled={!s.enabled}
							onValueChange={(after: boolean) => save({ after })}
						/>
						<TableSwitchRow
							label="Star Before the Word"
							subLabel="*helo"
							icon={<TableRowAssetIcon name="ArrowSmallLeftIcon" />}
							value={s.before}
							disabled={!s.enabled}
							onValueChange={(before: boolean) => save({ before })}
						/>
					</TableRowGroup>

					<TableRowGroup
						title="Matching"
						description="How alike a word must be to get replaced. Lower finds more, higher avoids wrong fixes. Bold and italic like *word* are never treated as a correction."
					>
						<RNView style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
							<RNView style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
								<Text variant="text-md/semibold" color="text-default">
									Minimum Match
								</Text>
								<Text variant="text-md/normal" color="text-muted">
									{`${Math.round(shown)}%`}
								</Text>
							</RNView>
							<Slider
								value={s.minimum}
								minimumValue={20}
								maximumValue={90}
								step={5}
								onValueChange={(next: number) => setDragging(next)}
								onSlidingComplete={(next: number) => {
									setDragging(null)
									save({ minimum: Math.round(next / 5) * 5 })
								}}
							/>
						</RNView>
						<TableSwitchRow
							label="Send Normally If Nothing Matches"
							subLabel="Off: show a message and send nothing"
							icon={<TableRowAssetIcon name="SendMessageIcon" />}
							value={s.sendIfNoMatch}
							onValueChange={(sendIfNoMatch: boolean) => save({ sendIfNoMatch })}
						/>
						<TableSwitchRow
							label="Show a Toast When Fixed"
							icon={<TableRowAssetIcon name="CircleCheckIcon" />}
							value={s.toast}
							onValueChange={(toast: boolean) => save({ toast })}
						/>
					</TableRowGroup>

					<TableRowGroup>
						<TableRow
							label="Reset to Defaults"
							icon={<TableRowAssetIcon name="RetryIcon" />}
							onPress={() => save({ ...defaults })}
						/>
					</TableRowGroup>
				</RNView>
			</ScrollView>
		</Page>
	)
}
