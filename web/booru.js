import { app } from "/scripts/app.js"
import { showError } from "./files.js"

// The tags of Danbooru and e621, read from booru/*.txt only when their setting is on

const LIMIT = "DavchaText.MaxTags"
const MAX_WORDS = 8

const source = (file, label) => ({
    id: `DavchaText.Tags.${file}`,
    category: ["DavchaText", "Suggestions", label],
    name: `${label} tags`,
    type: "boolean",
    defaultValue: false,
    onChange: (enabled) => toggle(file, label, enabled).catch(showError),
})

export const booruSettings = [
    {
        id: LIMIT,
        category: ["DavchaText", "Suggestions", "MaxTags"],
        name: "Maximum number of tags",
        tooltip: "In the list of suggestions, which can be scrolled.",
        type: "combo",
        options: [...[50, 100, 200, 500].map((value) => ({ text: String(value), value })), { text: "No limit", value: 0 }],
        defaultValue: 100,
    },
    source("e621", "e621"),
    source("danbooru", "Danbooru"),
]

const lists = new Map() // label -> lines of the file
const enabledLists = new Set()
let tags = [] // { name, key, count, aliases, source }, the most used first
let byKey = new Map()

const fold = (text) => text.toLowerCase().replaceAll("_", " ")

async function toggle(file, label, enabled) {
    if (enabled === enabledLists.has(label)) return
    if (!enabled) {
        enabledLists.delete(label)
        lists.delete(label)
        return merge()
    }
    enabledLists.add(label)
    try {
        const response = await fetch(new URL(`./booru/${file}.txt`, import.meta.url))
        if (!response.ok) throw new Error(`Could not read the ${label} tags (${response.status})`)
        const text = await response.text()
        if (!enabledLists.has(label)) return
        lists.set(label, text.split("\n"))
    } catch (error) {
        enabledLists.delete(label)
        throw error
    }
    merge()
}

function merge() {
    byKey = new Map()
    for (const label of ["Danbooru", "e621"]) {
        for (const line of lists.get(label) ?? []) {
            const [name, count, aliases] = line.split("\t")
            const key = fold(name)
            const tag = byKey.get(key)
            if (!tag) {
                byKey.set(key, { name, key, count: Number(count), aliases: `,${fold(aliases)}`, source: label })
                continue
            }
            tag.count += Number(count)
            tag.aliases += `,${fold(aliases)}`
            if (tag.source !== label) tag.source = `Danbooru, ${label}`
        }
    }
    tags = [...byKey.values()].sort((a, b) => b.count - a.count)
}

export const findTag = (text) => byKey.get(fold(text))

// The ends of the text that can be the start of a tag, the longest first
export function phrasesOf(text) {
    const part = text.match(/[^,<>{}|[\]]*$/)[0]
    const offset = text.length - part.length
    if (!part || /\s$/.test(part)) return []
    return [...part.matchAll(/[^\s(\\]+/g)].slice(-MAX_WORDS).map(({ index }) => {
        const typed = part.slice(index).replace(/\\([()])/g, "$1")
        return { length: text.length - offset - index, typed, key: fold(typed) }
    })
}

// Whether a word of the key starts with the text
export function hasStart(key, text) {
    for (let i = key.indexOf(text); i >= 0; i = key.indexOf(text, i + 1)) {
        if (!i || !/[\p{L}\p{N}]/u.test(key[i - 1])) return true
    }
    return false
}

// Returns { tag, phrase, alias }
export function searchTags(phrases, atStart, isShown) {
    if (!tags.length || !phrases.length) return []
    // "long h" is the start of a tag: leave out what "h" alone would find
    const start = phrases.findIndex(({ key }) => /^\S{3,} /.test(key) && tags.some((tag) => tag.key.startsWith(key)))
    if (start >= 0) phrases = phrases.slice(0, start + 1)
    const limit = app.extensionManager.setting.get(LIMIT) || Infinity
    const found = new Map()
    const add = (tag, phrase, alias) => {
        if (found.size < limit && !found.has(tag) && !isShown(tag.key)) found.set(tag, { tag, phrase, alias })
    }
    // What has a phrase also has the shorter ones
    const shortest = phrases.at(-1).key
    const candidates = tags.filter(({ key }) => atStart ? phrases.some((phrase) => key.startsWith(phrase.key)) : hasStart(key, shortest))
    for (const phrase of phrases) {
        const exact = byKey.get(phrase.key)
        if (exact) add(exact, phrase)
        for (const tag of candidates) {
            if (found.size >= limit) break
            if (atStart ? tag.key.startsWith(phrase.key) : hasStart(tag.key, phrase.key)) add(tag, phrase)
        }
    }
    for (const phrase of phrases) {
        for (const tag of tags) {
            if (found.size >= limit) break
            const i = tag.aliases.indexOf(`,${phrase.key}`)
            if (i >= 0) add(tag, phrase, tag.aliases.slice(i + 1).split(",", 1)[0])
        }
    }
    return [...found.values()]
}
