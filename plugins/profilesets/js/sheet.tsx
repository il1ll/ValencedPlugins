import { getAssetIdByName } from '@valenced/assets'
import { ActionSheetActionCreators, AlertActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { useEffect, useRef, useState } from 'react'
import { Animated, Image, Pressable, useWindowDimensions, View as RNView } from 'react-native'
import { applyProfile } from './apply'
import { avatarThumb, bannerThumb, captureProfile } from './capture'
import {
	deleteData,
	newId,
	readData,
	S,
	saveSets,
	sets,
	selectedGuild,
	toast,
	useSets,
	writeData,
} from './shared'
import type { ProfileSet } from './shared'
import type { ReactNode } from 'react'

const D: any = Design
const KEY = 'com.coder.profilesets.sheet'
const ALERT = 'com.coder.profilesets.alert'
const COLUMNS = 2
const ROWS = 3
const PER_PAGE = COLUMNS * ROWS

type Page = { name: 'list' } | { name: 'detail'; id: string } | { name: 'create' }

let useStyles: (() => Record<string, any>) | undefined

function styles() {
	useStyles ??= Design.createStyles({
		card: {
			borderRadius: 16,
			overflow: 'hidden',
			backgroundColor: Tokens.default.colors.CARD_BACKGROUND_DEFAULT ?? Tokens.default.colors.BACKGROUND_SECONDARY,
			borderWidth: 1,
			borderColor: Tokens.default.colors.BORDER_SUBTLE ?? Tokens.default.colors.BACKGROUND_MODIFIER_ACCENT,
		},
		banner: {
			backgroundColor: Tokens.default.colors.BACKGROUND_MODIFIER_ACCENT ?? Tokens.default.colors.BACKGROUND_TERTIARY,
		},
		avatarRing: {
			borderColor: Tokens.default.colors.CARD_BACKGROUND_DEFAULT ?? Tokens.default.colors.BACKGROUND_SECONDARY,
			backgroundColor: Tokens.default.colors.BACKGROUND_TERTIARY ?? Tokens.default.colors.BACKGROUND_SECONDARY,
		},
		dot: { backgroundColor: Tokens.default.colors.INTERACTIVE_MUTED ?? Tokens.default.colors.TEXT_MUTED },
		dotActive: { backgroundColor: Tokens.default.colors.INTERACTIVE_ACTIVE ?? Tokens.default.colors.TEXT_NORMAL },
		segment: {
			flexDirection: 'row',
			padding: 3,
			borderRadius: 12,
			backgroundColor: Tokens.default.colors.BACKGROUND_TERTIARY ?? Tokens.default.colors.BACKGROUND_SECONDARY,
		},
		segmentActive: {
			backgroundColor: Tokens.default.colors.BACKGROUND_MODIFIER_SELECTED ?? Tokens.default.colors.BACKGROUND_PRIMARY,
		},
	})
	return useStyles()
}

function shownName(name: string | null) {
	if (name) return name
	const user = S.UserStore?.getCurrentUser?.()
	return user?.globalName || user?.username || null
}

function errorText(error: unknown) {
	return error instanceof Error ? error.message : 'Something went wrong.'
}

function targetLabel(guildId?: string) {
	if (!guildId) return 'your Main Profile'
	return `your server profile in ${S.GuildStore?.getGuild?.(guildId)?.name ?? 'this server'}`
}

function sourceLabel(set: ProfileSet) {
	return set.scope === 'guild' ? `Server · ${set.guildName ?? 'Server'}` : 'Main Profile'
}

function confirm(
	title: string,
	content: string,
	action: string,
	variant: 'primary' | 'destructive',
	run: () => void,
) {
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
						text={action}
						variant={variant}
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

function Slide({ pageKey, direction, children }: { pageKey: string; direction: number; children: ReactNode }) {
	const { width } = useWindowDimensions()
	const progress = useRef(new Animated.Value(0)).current
	useEffect(() => {
		progress.setValue(direction === 0 ? 1 : 0)
		Animated.timing(progress, { toValue: 1, duration: 220, useNativeDriver: true }).start()
	}, [pageKey])
	const translateX = progress.interpolate({
		inputRange: [0, 1],
		outputRange: [direction * width * 0.35, 0],
	})
	return (
		<Animated.View style={{ flex: 1, opacity: progress, transform: [{ translateX }] }}>{children}</Animated.View>
	)
}

function Avatar({ uri, size }: { uri: string | null; size: number }) {
	const s = styles()
	return (
		<RNView
			style={[
				s.avatarRing,
				{ width: size + 6, height: size + 6, borderRadius: (size + 6) / 2, borderWidth: 3, overflow: 'hidden' },
			]}
		>
			{uri ? <Image source={{ uri }} style={{ width: size, height: size }} /> : null}
		</RNView>
	)
}

function SetCard({
	set,
	width,
	height,
	onPress,
}: {
	set: ProfileSet
	width: number
	height: number
	onPress: () => void
}) {
	const s = styles()
	const labelHeight = 22
	const cardHeight = Math.max(80, height - labelHeight - 4)
	const bannerHeight = Math.round(cardHeight * 0.42)
	const avatarSize = Math.max(26, Math.min(48, Math.round(cardHeight * 0.36)))
	return (
		<Pressable onPress={onPress} style={({ pressed }) => ({ width, height, gap: 4, opacity: pressed ? 0.7 : 1 })}>
			<RNView style={[s.card, { height: cardHeight }]}>
				<RNView style={[s.banner, { height: bannerHeight }]}>
					{set.bannerThumb ? (
						<Image
							source={{ uri: set.bannerThumb }}
							style={{ width: '100%', height: '100%' }}
							resizeMode="cover"
						/>
					) : null}
				</RNView>
				<RNView
					style={{
						flexDirection: 'row',
						alignItems: 'flex-end',
						gap: 8,
						marginTop: -Math.round(avatarSize / 2),
						paddingHorizontal: 8,
					}}
				>
					<Avatar uri={set.thumb} size={avatarSize} />
				</RNView>
				<RNView style={{ paddingHorizontal: 10, paddingTop: 4 }}>
					<D.Text variant="text-sm/bold" color="text-strong" lineClamp={1}>
						{set.displayName || shownName(null)}
					</D.Text>
					<D.Text variant="text-xs/medium" color="text-muted" lineClamp={1}>
						{sourceLabel(set)}
					</D.Text>
				</RNView>
			</RNView>
			<D.Text variant="text-sm/semibold" color="text-default" lineClamp={1} style={{ textAlign: 'center' }}>
				{set.name}
			</D.Text>
		</Pressable>
	)
}

function Header({
	title,
	subtitle,
	onBack,
	right,
}: {
	title: string
	subtitle?: string
	onBack?: () => void
	right?: ReactNode
}) {
	return (
		<RNView style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12 }}>
			{onBack ? (
				<D.IconButton
					icon={getAssetIdByName('ArrowSmallLeftIcon')}
					variant="secondary"
					size="sm"
					accessibilityLabel="Back"
					onPress={onBack}
				/>
			) : null}
			<RNView style={{ flex: 1 }}>
				<D.Text variant="heading-lg/bold" color="text-strong" lineClamp={1}>
					{title}
				</D.Text>
				{subtitle ? (
					<D.Text variant="text-sm/medium" color="text-muted" lineClamp={1}>
						{subtitle}
					</D.Text>
				) : null}
			</RNView>
			{right}
		</RNView>
	)
}

function ListPage({
	all,
	target,
	onOpen,
	onCreate,
}: {
	all: ProfileSet[]
	target: string
	onOpen: (id: string) => void
	onCreate: () => void
}) {
	const s = styles()
	const [grid, setGrid] = useState({ width: 0, height: 0 })
	const [page, setPage] = useState(0)
	const [direction, setDirection] = useState(0)
	const pages = Math.max(1, Math.ceil(all.length / PER_PAGE))
	const current = Math.min(page, pages - 1)
	const gap = 12
	const cardWidth = Math.floor((grid.width - gap * (COLUMNS - 1)) / COLUMNS)
	const cardHeight = Math.floor((grid.height - gap * (ROWS - 1)) / ROWS)
	const shown = all.slice(current * PER_PAGE, current * PER_PAGE + PER_PAGE)

	const go = (next: number) => {
		if (next < 0 || next >= pages || next === current) return
		setDirection(next > current ? 1 : -1)
		setPage(next)
	}

	return (
		<RNView style={{ flex: 1 }}>
			<Header
				title="Profile Sets"
				subtitle={`Loads into ${target}`}
				right={
					<D.Button
						text="New"
						size="sm"
						variant="primary"
						icon={getAssetIdByName('PlusSmallIcon')}
						onPress={onCreate}
					/>
				}
			/>
			{all.length ? (
				<RNView style={{ flex: 1, paddingHorizontal: 16 }}>
					<RNView
						style={{ flex: 1 }}
						onLayout={event => {
							const { width, height } = event.nativeEvent.layout
							if (width !== grid.width || height !== grid.height) setGrid({ width, height })
						}}
					>
						{grid.width > 0 ? (
							<Slide pageKey={`grid-${current}`} direction={direction}>
								<RNView style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
									{shown.map(set => (
										<SetCard
											key={set.id}
											set={set}
											width={cardWidth}
											height={cardHeight}
											onPress={() => onOpen(set.id)}
										/>
									))}
								</RNView>
							</Slide>
						) : null}
					</RNView>
					<RNView
						style={{
							flexDirection: 'row',
							alignItems: 'center',
							justifyContent: 'space-between',
							paddingVertical: 12,
							opacity: pages > 1 ? 1 : 0.4,
						}}
					>
							<D.IconButton
								icon={getAssetIdByName('ArrowSmallLeftIcon')}
								variant="secondary"
								size="sm"
								accessibilityLabel="Previous page"
								disabled={current === 0}
								onPress={() => go(current - 1)}
							/>
							<D.Text variant="text-md/semibold" color="text-default">
								{`${current + 1} / ${pages}`}
							</D.Text>
							<D.IconButton
								icon={getAssetIdByName('ArrowSmallRightIcon')}
								variant="secondary"
								size="sm"
								accessibilityLabel="Next page"
								disabled={current >= pages - 1}
								onPress={() => go(current + 1)}
							/>
					</RNView>
				</RNView>
			) : (
				<RNView style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
					<D.Text variant="heading-md/semibold" color="text-strong">
						No sets yet
					</D.Text>
					<D.Text variant="text-sm/medium" color="text-muted" style={{ textAlign: 'center' }}>
						Save your current profile as a set, then load it back here any time.
					</D.Text>
					<D.Button text="Save Current Profile" variant="primary" onPress={onCreate} />
				</RNView>
			)}
		</RNView>
	)
}

function DetailPage({
	set,
	target,
	busy,
	onBack,
	onLoad,
	onUpdate,
	onDelete,
}: {
	set: ProfileSet
	target: string
	busy: string | null
	onBack: () => void
	onLoad: () => void
	onUpdate: () => void
	onDelete: () => void
}) {
	const s = styles()
	return (
		<RNView style={{ flex: 1 }}>
			<Header title={set.name} subtitle={sourceLabel(set)} onBack={onBack} />
			<RNView style={{ paddingHorizontal: 16, gap: 16, flex: 1 }}>
				<RNView style={s.card}>
					<RNView style={[s.banner, { height: 110 }]}>
						{set.bannerThumb ? (
							<Image
								source={{ uri: set.bannerThumb }}
								style={{ width: '100%', height: '100%' }}
								resizeMode="cover"
							/>
						) : null}
					</RNView>
					<RNView style={{ marginTop: -40, paddingHorizontal: 14 }}>
						<Avatar uri={set.thumb} size={74} />
					</RNView>
					<RNView style={{ padding: 14, paddingTop: 8, gap: 2 }}>
						<D.Text variant="heading-md/bold" color="text-strong" lineClamp={1}>
							{set.name}
						</D.Text>
						<D.Text variant="text-sm/medium" color="text-muted">
							Saved {new Date(set.updatedAt).toLocaleString()}
						</D.Text>
					</RNView>
				</RNView>
				<D.Text variant="text-sm/medium" color="text-muted">
					Loading puts this set into {target}. Nothing changes on your account until you press Save in Edit
					Profile.
				</D.Text>
				<D.Stack spacing={8}>
					<D.Button
						text={busy ?? 'Load Set'}
						variant="primary"
						loading={Boolean(busy)}
						disabled={Boolean(busy)}
						icon={getAssetIdByName('DownloadIcon')}
						onPress={onLoad}
					/>
					<D.Button
						text="Update From Current Profile"
						variant="secondary"
						disabled={Boolean(busy)}
						icon={getAssetIdByName('RefreshIcon')}
						onPress={onUpdate}
					/>
					<D.Button
						text="Delete Set"
						variant="destructive"
						disabled={Boolean(busy)}
						icon={getAssetIdByName('TrashIcon')}
						onPress={onDelete}
					/>
				</D.Stack>
			</RNView>
		</RNView>
	)
}

function CreatePage({
	count,
	target,
	busy,
	onBack,
	onSave,
}: {
	count: number
	target: string
	busy: string | null
	onBack: () => void
	onSave: (name: string) => void
}) {
	const [name, setName] = useState('')
	return (
		<RNView style={{ flex: 1 }}>
			<Header title="New Set" subtitle={`From ${target}`} onBack={onBack} />
			<RNView style={{ paddingHorizontal: 16, gap: 12 }}>
				<D.TextInput
					label="Name"
					value={name}
					onChange={setName}
					placeholder={`Set ${count + 1}`}
					maxLength={60}
					autoFocus
				/>
				<D.Text variant="text-sm/medium" color="text-muted">
					Saves your avatar and banner in the best quality, name, name style, pronouns, bio, profile theme,
					decoration, effect, frame, nameplate, server tag and badge order. Unsaved edits are included.
				</D.Text>
				<D.Button
					text={busy ?? 'Save Set'}
					variant="primary"
					loading={Boolean(busy)}
					disabled={Boolean(busy)}
					onPress={() => onSave(name.trim() || `Set ${count + 1}`)}
				/>
			</RNView>
		</RNView>
	)
}

function TargetPicker({
	guildId,
	value,
	onChange,
}: {
	guildId?: string
	value?: string
	onChange: (next?: string) => void
}) {
	const s = styles()
	const options: { key?: string; label: string }[] = [{ key: undefined, label: 'Main Profile' }]
	if (guildId) options.push({ key: guildId, label: S.GuildStore?.getGuild?.(guildId)?.name ?? 'Server' })
	return (
		<RNView style={{ paddingHorizontal: 16, paddingBottom: 12, gap: 6 }}>
			<D.Text variant="text-xs/semibold" color="text-muted">
				{guildId ? 'PROFILE' : 'PROFILE · pick a server in Per-server Profiles to use it here'}
			</D.Text>
			<RNView style={s.segment}>
				{options.map(option => {
					const active = option.key === value
					return (
						<Pressable
							key={option.key ?? 'main'}
							onPress={() => onChange(option.key)}
							style={[{ flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' }, active && s.segmentActive]}
						>
							<D.Text variant="text-sm/semibold" color={active ? 'text-strong' : 'text-muted'} lineClamp={1}>
								{option.label}
							</D.Text>
						</Pressable>
					)
				})}
			</RNView>
		</RNView>
	)
}

function ProfileSetsSheet() {
	const { height } = useWindowDimensions()
	const all = [...useSets()].sort((a, b) => a.createdAt - b.createdAt)
	const [page, setPage] = useState<Page>({ name: 'list' })
	const [direction, setDirection] = useState(0)
	const [busy, setBusy] = useState<string | null>(null)
	const serverChoice = selectedGuild()
	const [guildId, setGuildId] = useState<string | undefined>(undefined)
	const target = targetLabel(guildId)
	const sheetHeight = Math.round(height * 0.9)

	const navigate = (next: Page, dir: number) => {
		setDirection(dir)
		setPage(next)
	}

	async function capture(id: string, label: string, existing?: ProfileSet) {
		const [data, thumb, banner] = await Promise.all([
			captureProfile(guildId),
			avatarThumb(guildId),
			bannerThumb(guildId),
		])
		await writeData(id, data)
		const now = Date.now()
		const entry: ProfileSet = {
			id,
			name: label,
			scope: guildId ? 'guild' : 'main',
			guildName: guildId ? (S.GuildStore?.getGuild?.(guildId)?.name ?? null) : null,
			createdAt: existing?.createdAt ?? now,
			updatedAt: now,
			thumb,
			bannerThumb: banner,
			displayName: shownName(data.name),
		}
		const list = sets()
		await saveSets(existing ? list.map(item => (item.id === id ? entry : item)) : [...list, entry])
	}

	async function create(label: string) {
		setBusy('Saving…')
		try {
			const id = newId()
			await capture(id, label)
			toast(`Saved "${label}"`)
			navigate({ name: 'detail', id }, 1)
		} catch (error) {
			toast(errorText(error), true)
		} finally {
			setBusy(null)
		}
	}

	function load(set: ProfileSet) {
		confirm(
			'Load This Set?',
			`"${set.name}" will be put into ${target}.\n\nReview it, then press Save in Edit Profile yourself. Nothing is saved before that.`,
			'Load',
			'primary',
			async () => {
				setBusy('Loading…')
				try {
					const data = await readData(set.id)
					applyProfile(data, guildId)
					ActionSheetActionCreators.hideActionSheet(KEY)
					toast(`Loaded "${set.name}"`)
				} catch (error) {
					toast(errorText(error), true)
				} finally {
					setBusy(null)
				}
			},
		)
	}

	function update(set: ProfileSet) {
		confirm(
			'Update This Set?',
			`"${set.name}" will be replaced with what is in ${target} right now, including unsaved edits.`,
			'Update',
			'primary',
			async () => {
				setBusy('Updating…')
				try {
					await capture(set.id, set.name, set)
					toast(`Updated "${set.name}"`)
				} catch (error) {
					toast(errorText(error), true)
				} finally {
					setBusy(null)
				}
			},
		)
	}

	function remove(set: ProfileSet) {
		confirm('Delete This Set?', `"${set.name}" will be deleted from this device.`, 'Delete', 'destructive', async () => {
			await deleteData(set.id)
			await saveSets(sets().filter(item => item.id !== set.id))
			navigate({ name: 'list' }, -1)
		})
	}

	const detail = page.name === 'detail' ? all.find(set => set.id === page.id) : undefined
	const pageKey = page.name === 'detail' ? `detail-${page.id}` : page.name

	return (
		<D.ActionSheet startExpanded startHeight={sheetHeight} maxHeight={sheetHeight}>
			<RNView style={{ height: sheetHeight - 40, paddingTop: 4 }}>
				<TargetPicker guildId={serverChoice} value={guildId} onChange={setGuildId} />
				<Slide pageKey={pageKey} direction={direction}>
					{page.name === 'create' ? (
						<CreatePage
							count={all.length}
							target={target}
							busy={busy}
							onBack={() => navigate({ name: 'list' }, -1)}
							onSave={label => void create(label)}
						/>
					) : detail ? (
						<DetailPage
							set={detail}
							target={target}
							busy={busy}
							onBack={() => navigate({ name: 'list' }, -1)}
							onLoad={() => load(detail)}
							onUpdate={() => update(detail)}
							onDelete={() => remove(detail)}
						/>
					) : (
						<ListPage
							all={all}
							target={target}
							onOpen={id => navigate({ name: 'detail', id }, 1)}
							onCreate={() => navigate({ name: 'create' }, 1)}
						/>
					)}
				</Slide>
			</RNView>
		</D.ActionSheet>
	)
}

export function openSets() {
	ActionSheetActionCreators.openLazy(Promise.resolve({ default: ProfileSetsSheet }), KEY, {})
}
