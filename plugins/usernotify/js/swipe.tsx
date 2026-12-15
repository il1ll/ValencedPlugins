import { beforeJSX } from '@valenced/react/jsx-runtime'
import { useEffect, useMemo, useRef } from 'react'
import {
	Animated,
	Easing,
	PanResponder,
	Pressable,
	useWindowDimensions,
} from 'react-native'
import { toasts } from './toasts'
import type { ComponentProps } from 'react'

const SLOP = 10
const DISTANCE = 0.32
const LIFT = 36
const VELOCITY = 0.45
const PULL = 0.18
const SPRING = {
	mass: 0.35,
	damping: 15,
	stiffness: 350,
	useNativeDriver: true,
} as const

const FLING_MS = 220

const marks = new WeakMap<object, string>()
const bases = new WeakMap<object, object | undefined>()
const hidden = new WeakSet<object>()
let inner = false

export function swipeStyle(key: string, style?: object): object {
	const mark = { ...style }
	marks.set(mark, key)
	bases.set(mark, style)
	return mark
}

function markOf(style: unknown): object | undefined {
	if (!Array.isArray(style)) return undefined
	for (const item of style) {
		if (item && typeof item === 'object' && marks.has(item)) return item
	}
	return undefined
}

function entryOf(key: string) {
	return toasts()
		?.list()
		.find(item => item.key === key)
}

function hide(key: string) {
	const api = toasts()
	const entry = entryOf(key)
	if (!entry || !api) return
	const current = entry.containerStyle as object | undefined
	const base = current && marks.has(current) ? bases.get(current) : current
	const mark = swipeStyle(key, { ...base, opacity: 0 })
	hidden.add(mark)
	api.update(entry.id, { containerStyle: mark })
}

function dismiss(key: string) {
	const entry = entryOf(key)
	if (entry) toasts()?.close(entry.id)
}

type SwipeProps = ComponentProps<typeof Pressable> & {
	swipeKey: string
	swipeHidden: boolean
}

function SwipeCard({ swipeKey, swipeHidden, ...props }: SwipeProps) {
	const { width } = useWindowDimensions()
	const values = useRef({
		x: new Animated.Value(0),
		y: new Animated.Value(0),
	}).current
	const size = useRef({ width: 0, height: 0 })
	const gone = useRef(false)
	const key = useRef(swipeKey)
	key.current = swipeKey
	const screen = useRef(width)
	screen.current = width

	useEffect(() => {
		if (swipeHidden) dismiss(swipeKey)
	}, [swipeHidden, swipeKey])

	const pan = useMemo(() => {
		const settle = () => {
			Animated.parallel([
				Animated.spring(values.x, { ...SPRING, toValue: 0 }),
				Animated.spring(values.y, { ...SPRING, toValue: 0 }),
			]).start()
		}
		const fling = (x: number, y: number) => {
			gone.current = true
			const out = {
				duration: FLING_MS,
				easing: Easing.out(Easing.cubic),
				useNativeDriver: true,
			}
			Animated.parallel([
				Animated.timing(values.x, { ...out, toValue: x }),
				Animated.timing(values.y, { ...out, toValue: y }),
			]).start(() => hide(key.current))
		}
		const claims = (dx: number, dy: number) =>
			!gone.current &&
			((Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) ||
				(dy < -SLOP && Math.abs(dy) > Math.abs(dx)))
		return PanResponder.create({
			onMoveShouldSetPanResponderCapture: (_event, g) => claims(g.dx, g.dy),
			onMoveShouldSetPanResponder: (_event, g) => claims(g.dx, g.dy),
			onPanResponderTerminationRequest: () => false,
			onPanResponderGrant: () => {
				values.x.stopAnimation()
				values.y.stopAnimation()
			},
			onPanResponderMove: (_event, g) => {
				values.x.setValue(g.dx)
				values.y.setValue(g.dy < 0 ? g.dy : g.dy * PULL)
			},
			onPanResponderRelease: (_event, g) => {
				const reach = (size.current.width || screen.current) * DISTANCE
				const across =
					Math.abs(g.dx) > reach ||
					(Math.abs(g.vx) > VELOCITY && Math.abs(g.dx) > SLOP)
				const up = g.dy < -LIFT || (g.vy < -VELOCITY && g.dy < -SLOP)
				if (across && Math.abs(g.dx) >= Math.abs(g.dy)) {
					const side = g.dx === 0 ? Math.sign(g.vx) || 1 : Math.sign(g.dx)
					fling(
						side * (screen.current + (size.current.width || 0)),
						g.dy < 0 ? g.dy : 0,
					)
				} else if (up) {
					fling(g.dx, -(size.current.height + LIFT * 4))
				} else {
					settle()
				}
			},
			onPanResponderTerminate: settle,
		})
	}, [values])

	const distance = Animated.add(
		values.x.interpolate({
			inputRange: [-1, 0, 1],
			outputRange: [1, 0, 1],
			extrapolate: 'extend',
		}),
		values.y.interpolate({
			inputRange: [-1, 0, 1],
			outputRange: [1, 0, 0],
			extrapolate: 'extend',
		}),
	)
	const opacity = distance.interpolate({
		inputRange: [0, Math.max(width * 0.6, 1)],
		outputRange: [1, 0],
		extrapolate: 'clamp',
	})

	inner = true
	const card = <Pressable {...props} />
	inner = false

	return (
		<Animated.View
			{...pan.panHandlers}
			onLayout={event => {
				size.current = {
					width: event.nativeEvent.layout.width,
					height: event.nativeEvent.layout.height,
				}
			}}
			style={{
				alignSelf: 'stretch',
				opacity,
				transform: [{ translateX: values.x }, { translateY: values.y }],
			}}
		>
			{card}
		</Animated.View>
	)
}

export function installSwipe() {
	return beforeJSX(Pressable, args => {
		if (inner) return args as any
		const mark = markOf((args[1] as any)?.style)
		if (!mark) return args as any
		return [
			SwipeCard,
			{
				...(args[1] as object),
				swipeKey: marks.get(mark),
				swipeHidden: hidden.has(mark),
			},
			...args.slice(2),
		] as any
	})
}
