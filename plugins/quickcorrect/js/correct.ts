export interface Correction {
	text: string
	words: number
}

export interface TriggerOptions {
	after: boolean
	before: boolean
}

export function parseCorrection(content: string, options: TriggerOptions): Correction | null {
	const trimmed = content.trim()
	if (!trimmed || trimmed.includes('\n') || trimmed.length > 200) return null
	if (/^\*{2}|\*{2}$/.test(trimmed)) return null
	const after = trimmed.endsWith('*')
	const before = trimmed.startsWith('*')
	if (after && before) return null
	let text: string
	if (after && options.after) text = trimmed.slice(0, -1)
	else if (before && options.before) text = trimmed.slice(1)
	else return null
	text = text.trim()
	if (!text || text.includes('*')) return null
	const words = text.split(/\s+/).length
	if (words > 5) return null
	return { text, words }
}

function distance(a: string, b: string): number {
	const rows = a.length + 1
	const cols = b.length + 1
	const d: number[][] = Array.from({ length: rows }, (_, i) => {
		const row = new Array<number>(cols).fill(0)
		row[0] = i
		return row
	})
	for (let j = 0; j < cols; j++) d[0]![j] = j
	for (let i = 1; i < rows; i++) {
		for (let j = 1; j < cols; j++) {
			const cost = a[i - 1] === b[j - 1] ? 0 : 1
			let value = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
				value = Math.min(value, d[i - 2]![j - 2]! + 1)
			d[i]![j] = value
		}
	}
	return d[a.length]![b.length]!
}

function similarity(a: string, b: string): number {
	const x = a.toLowerCase()
	const y = b.toLowerCase()
	if (!x.length && !y.length) return 1
	return 1 - distance(x, y) / Math.max(x.length, y.length)
}

interface Token {
	start: number
	end: number
	core: string
	coreStart: number
	coreEnd: number
}

function isWordChar(char: string) {
	if (/[A-Za-z0-9]/.test(char)) return true
	const code = char.charCodeAt(0)
	if (code < 128) return false
	return !/[\s\u2000-\u206F\u3000-\u303F\uFF00-\uFF0F\u060C\u061B\u061F\u06D4]/.test(char)
}

const SKIP = /^(<[@#:a][^>]*>|https?:\/\/\S+|:[\w~-]+:)$/

function tokenize(content: string): Token[] {
	const tokens: Token[] = []
	const pattern = /\S+/g
	let match: RegExpExecArray | null
	while ((match = pattern.exec(content))) {
		const raw = match[0]
		const start = match.index
		let lead = 0
		while (lead < raw.length && !isWordChar(raw[lead]!)) lead++
		let trail = 0
		while (trail < raw.length - lead && !isWordChar(raw[raw.length - 1 - trail]!)) trail++
		const core = raw.slice(lead, Math.max(lead, raw.length - trail))
		tokens.push({
			start,
			end: start + raw.length,
			core: SKIP.test(raw) ? '' : core,
			coreStart: start + lead,
			coreEnd: start + Math.max(lead, raw.length - trail),
		})
	}
	return tokens
}

export function applyCorrection(content: string, correction: Correction, minimum: number): string | null {
	const tokens = tokenize(content)
	const size = correction.words
	if (tokens.length < size) return null
	let best: { score: number; from: number; to: number } | null = null
	for (let index = 0; index + size <= tokens.length; index++) {
		const window = tokens.slice(index, index + size)
		if (window.some(token => !token.core)) continue
		const first = window[0]!
		const last = window[window.length - 1]!
		const phrase = content.slice(first.coreStart, last.coreEnd)
		if (phrase.toLowerCase() === correction.text.toLowerCase()) continue
		const score = similarity(phrase, correction.text)
		if (score < minimum) continue
		if (!best || score >= best.score) best = { score, from: first.coreStart, to: last.coreEnd }
	}
	if (!best) return null
	return content.slice(0, best.from) + correction.text + content.slice(best.to)
}
