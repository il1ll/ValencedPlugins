import Page from '@valenced/components/Page'
import TableRowAssetIcon from '@valenced/components/TableRowAssetIcon'
import { Design } from '@valenced/discord/design'
import { useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import {
	defaults,
	job,
	openChannel,
	save,
	stop,
	subscribe,
	useSettings,
} from './shared'
import type { Job } from './shared'

const D: any = Design

function SliderRow({
	label,
	hint,
	value,
	min,
	max,
	step,
	format,
	onDone,
}: {
	label: string
	hint?: string
	value: number
	min: number
	max: number
	step: number
	format: (value: number) => string
	onDone: (value: number) => void
}) {
	const { Text, Slider } = D
	const [dragging, setDragging] = useState<number | null>(null)
	const shown = dragging ?? value
	return (
		<View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
			<View
				style={{
					flexDirection: 'row',
					justifyContent: 'space-between',
					alignItems: 'center',
				}}
			>
				<Text variant="text-md/semibold" color="text-default">
					{label}
				</Text>
				<Text variant="text-md/normal" color="text-muted">
					{format(shown)}
				</Text>
			</View>
			<Slider
				value={value}
				minimumValue={min}
				maximumValue={max}
				step={step}
				onValueChange={(next: number) => setDragging(next)}
				onSlidingComplete={(next: number) => {
					setDragging(null)
					onDone(Math.round(next / step) * step)
				}}
			/>
			{hint ? (
				<Text variant="text-xs/medium" color="text-muted">
					{hint}
				</Text>
			) : null}
		</View>
	)
}

function useJob(): Job | null {
	const [, setTick] = useState(0)
	useEffect(() => subscribe(() => setTick(t => t + 1)), [])
	useEffect(() => {
		const timer = setInterval(() => setTick(t => t + 1), 1000)
		return () => clearInterval(timer)
	}, [])
	return job
}

const PHASES: Record<Job['phase'], string> = {
	scanning: 'Looking for your messages',
	deleting: 'Deleting',
	waiting: 'Waiting',
	done: 'Finished',
	stopped: 'Stopped',
	failed: 'Stopped with an error',
}

function elapsed(since: number, until?: number) {
	const total = Math.max(0, Math.floor(((until ?? Date.now()) - since) / 1000))
	const m = Math.floor(total / 60)
	const s = total % 60
	return m ? `${m}m ${s}s` : `${s}s`
}

function JobGroup({ current }: { current: Job | null }) {
	const { TableRowGroup, TableRow, Button } = D
	if (!current)
		return (
			<TableRowGroup title="Status">
				<TableRow
					label="Nothing running"
					subLabel="Long-press a message, a DM or a channel to start."
					icon={<TableRowAssetIcon name="CircleInformationIcon" />}
				/>
			</TableRowGroup>
		)
	const live =
		current.phase === 'scanning' ||
		current.phase === 'deleting' ||
		current.phase === 'waiting'
	return (
		<TableRowGroup title={live ? 'Running' : 'Last Run'}>
			<TableRow
				label={current.channelName}
				arrow
				onPress={() => openChannel(current.channelId)}
				subLabel={`${PHASES[current.phase]}${current.note ? ` · ${current.note}` : ''}`}
				icon={
					<TableRowAssetIcon
						name={
							live
								? 'TrashIcon'
								: current.phase === 'done'
									? 'CircleCheckIcon'
									: 'CircleErrorIcon'
						}
					/>
				}
			/>
			<TableRow
				label={`${current.deleted} deleted · ${current.skipped} skipped`}
				subLabel={`${current.scanned} messages checked · ${elapsed(current.startedAt, current.endedAt)}`}
				icon={<TableRowAssetIcon name="ClockIcon" />}
			/>
			{live ? (
				<View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
					<Button
						text="Stop Deleting"
						variant="destructive"
						icon={undefined}
						onPress={stop}
					/>
				</View>
			) : null}
		</TableRowGroup>
	)
}

export default function SettingsPage() {
	const { TableRowGroup, TableSwitchRow, TableRow } = D
	const s = useSettings()
	const current = useJob()
	const max = Math.round(s.delay * (1 + s.variation / 100) * 10) / 10

	return (
		<Page>
			<ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
				<View style={{ gap: 24, paddingTop: 16 }}>
					<JobGroup current={current} />

					<TableRowGroup
						title="Speed"
						description={`Each message waits between ${s.delay}s and ${max}s before the next one.`}
					>
						<SliderRow
							label="Delay"
							hint="The shortest wait between two deletes."
							value={s.delay}
							min={0.5}
							max={15}
							step={0.5}
							format={v => `${v.toFixed(1)}s`}
							onDone={delay => save({ delay })}
						/>
						<SliderRow
							label="Variation"
							hint="Adds a random extra wait on top of the delay, up to this much."
							value={s.variation}
							min={0}
							max={100}
							step={5}
							format={v => `+${Math.round(v)}%`}
							onDone={variation => save({ variation })}
						/>
					</TableRowGroup>

					<TableRowGroup
						title="Rate Limits"
						description="If Discord says to slow down, a toast shows and deleting pauses before trying the same message again."
					>
						<SliderRow
							label="Wait After a Rate Limit"
							hint="Uses Discord's own wait time if it asks for longer."
							value={s.rateWait}
							min={1}
							max={60}
							step={1}
							format={v => `${Math.round(v)}s`}
							onDone={rateWait => save({ rateWait })}
						/>
					</TableRowGroup>

					<TableRowGroup title="Which Messages">
						<TableSwitchRow
							label="Only Older Messages"
							subLabel={`Keep anything newer than ${s.olderDays} day${s.olderDays === 1 ? '' : 's'}`}
							icon={<TableRowAssetIcon name="CalendarIcon" />}
							value={s.olderOnly}
							onValueChange={(olderOnly: boolean) => save({ olderOnly })}
						/>
						{s.olderOnly ? (
							<SliderRow
								label="Older Than"
								value={s.olderDays}
								min={1}
								max={365}
								step={1}
								format={v =>
									`${Math.round(v)} day${Math.round(v) === 1 ? '' : 's'}`
								}
								onDone={olderDays => save({ olderDays })}
							/>
						) : null}
						<TableSwitchRow
							label="Include the Held Message"
							subLabel="Also delete the message you long-pressed"
							icon={<TableRowAssetIcon name="ChatIcon" />}
							value={s.includeHeld}
							onValueChange={(includeHeld: boolean) => save({ includeHeld })}
						/>
						<TableSwitchRow
							label="Skip Pinned Messages"
							subLabel="Leave your pinned messages alone"
							icon={<TableRowAssetIcon name="StarIcon" />}
							value={s.skipPinned}
							onValueChange={(skipPinned: boolean) => save({ skipPinned })}
						/>
					</TableRowGroup>

					<TableRowGroup title="Notifications">
						<TableSwitchRow
							label="Progress Toasts"
							subLabel="A toast every 25 deleted messages"
							icon={<TableRowAssetIcon name="BellIcon" />}
							value={s.progressToasts}
							onValueChange={(progressToasts: boolean) =>
								save({ progressToasts })
							}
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
