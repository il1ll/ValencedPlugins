import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { defaults, save, useSettings } from './shared'

const D: any = Design

export default function SettingsPage() {
	const { TableRowGroup, TableSwitchRow, TableRow, Text, Slider } = D
	const s = useSettings()
	const [dragging, setDragging] = useState<number | null>(null)
	const shown = dragging ?? s.volume

	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<View style={{ gap: 24, paddingTop: 16 }}>
					<TableRowGroup
						title="Features"
						description="Unlocks only these features. Nothing else changes."
					>
						<TableSwitchRow
							label="Soundboard"
							subLabel="Use sounds from every server"
							icon={<TableRowAssetIcon name="SoundboardIcon" />}
							value={s.soundboard}
							onValueChange={(soundboard: boolean) => save({ soundboard })}
						/>
						<TableSwitchRow
							label="App Icons"
							subLabel="Pick any app icon"
							icon={<TableRowAssetIcon name="ImageIcon" />}
							value={s.appIcons}
							onValueChange={(appIcons: boolean) => save({ appIcons })}
						/>
						<TableSwitchRow
							label="Themes"
							subLabel="Use Nitro app themes"
							icon={<TableRowAssetIcon name="PaintPaletteIcon" />}
							value={s.themes}
							onValueChange={(themes: boolean) => save({ themes })}
						/>
					</TableRowGroup>

					<TableRowGroup
						title="Locked Sounds"
						description="Sounds that need Nitro go through your microphone so everyone hears them. If you are muted, only the sound is sent, never your voice, and you are muted again when it ends."
					>
						<View
							style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}
						>
							<View
								style={{
									flexDirection: 'row',
									justifyContent: 'space-between',
									alignItems: 'center',
								}}
							>
								<Text variant="text-md/semibold" color="text-default">
									Volume
								</Text>
								<Text variant="text-md/normal" color="text-muted">
									{`${Math.round(shown)}%`}
								</Text>
							</View>
							<Slider
								value={s.volume}
								minimumValue={10}
								maximumValue={200}
								step={5}
								onValueChange={(next: number) => setDragging(next)}
								onSlidingComplete={(next: number) => {
									setDragging(null)
									save({ volume: Math.round(next / 5) * 5 })
								}}
							/>
						</View>
						<TableSwitchRow
							label="Boost-Locked Sounds"
							subLabel="Play sounds a server lost its boosts for, even if you have Nitro"
							icon={<TableRowAssetIcon name="BoostTier3Icon" />}
							value={s.boostLocked}
							onValueChange={(boostLocked: boolean) => save({ boostLocked })}
						/>
						<TableSwitchRow
							label="Hear It Yourself"
							subLabel="Also play the sound on this phone"
							icon={<TableRowAssetIcon name="HeadphonesIcon" />}
							value={s.hearSelf}
							onValueChange={(hearSelf: boolean) => save({ hearSelf })}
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
