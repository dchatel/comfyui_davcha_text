import { app } from "/scripts/app.js"
import { api } from "/scripts/api.js"
import { findTag } from "./booru.js"
import { isEnabled } from "./fields.js"
import { readFile, showError, writeFile } from "./files.js"

// The words typed in the editors, "Typed", and those only seen in Show Text, "Generated". "uses" is
// the number of prompts a word was typed for, or of different generated texts with it.

const FILE = "words.json"
const LEARN = "DavchaText.LearnWords"
const MIN_LENGTH = 4
const MAX_TEXTS = 2000
const MAX_QUEUED = 200

export const MIN_USES = 2 // leaves out most of the typing mistakes

export const wordSettings = [
    {
        id: LEARN,
        category: ["DavchaText", "Suggestions", "LearnWords"],
        name: "Learn words",
        tooltip: "Typed: when a prompt is queued, the words typed in the texts with Learn on. Generated: from Show Text.",
        type: "combo",
        options: [
            { text: "Never", value: "never" },
            { text: "Typed", value: "typed" },
            { text: "Typed and generated", value: "both" },
        ],
        defaultValue: "both",
    },
]

export let words = [] // { word, source, uses }
let texts = [] // hashes of the generated texts already counted, the oldest first
const typed = new Map() // key of a field -> tokens typed in it since they were last learned
let queued = [] // texts of the last queued prompts
let pending = Promise.resolve()

export async function loadWords() {
    const data = await readFile(FILE, { words: [], texts: [] })
    words = data.words
    texts = data.texts
}

// One change at a time, from the file since another tab may have changed it
function change(update) {
    const result = pending.then(async () => {
        await loadWords()
        if (update()) await writeFile(FILE, { words, texts })
    })
    pending = result.catch(() => {})
    return result
}

export function removeWords(removed) {
    return change(() => {
        words = words.filter(({ word }) => !removed.has(word))
        return true
    })
}

function hash(text) {
    let a = 0x811c9dc5
    let b = 5381
    for (let i = 0; i < text.length; i++) {
        a = Math.imul(a ^ text.charCodeAt(i), 0x01000193)
        b = Math.imul(b, 33) ^ text.charCodeAt(i)
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

const TOKEN = /[\p{L}\p{M}\p{N}_-]+/gu
const MAX_TAG_TOKENS = 8

function tokensOf(text) {
    return [...text.matchAll(TOKEN)].map(({ 0: token, index }) => ({ key: token.toLowerCase(), from: index, to: index + token.length }))
}

function wordsOf(text) {
    const result = new Map() // lower case -> as written
    for (const [token] of text.replace(/<[^>\n]*>/g, " ").matchAll(TOKEN)) {
        const word = token.replace(/^[_-]+|[_-]+$/g, "")
        const key = word.toLowerCase()
        if (word.length < MIN_LENGTH || /\p{N}/u.test(word)) continue
        // A capital may only come from the start of a sentence
        if (!result.has(key) || word === key) result.set(key, word)
    }
    return result
}

const entries = () => new Map(words.map((entry) => [entry.word.toLowerCase(), entry]))

function learn(known, found, source) {
    for (const [key, word] of found) {
        let entry = known.get(key)
        if (!entry) {
            entry = { word, source, uses: 0 }
            known.set(key, entry)
            words.push(entry)
        }
        if (source === "Typed") entry.source = source
        if (entry.source === source) entry.uses++
        if (word === key) entry.word = word
    }
}

export function learnGenerated(list) {
    if (!isEnabled() || app.extensionManager.setting.get(LEARN) !== "both") return
    change(() => {
        const known = entries()
        const added = list.map((text) => text.trim()).filter((text) => text && !texts.includes(hash(text)))
        for (const text of new Set(added)) {
            // Only what is new: Show Text may just repeat a text of the prompt
            const generated = queued.toSorted((a, b) => b.length - a.length).reduce((rest, own) => rest.replaceAll(own, " "), text)
            learn(known, wordsOf(generated), "Generated")
            texts.push(hash(text))
        }
        texts = texts.slice(-MAX_TEXTS)
        return added.length > 0
    }).catch(showError)
}

// Called for each change made by typing, with the changed part of the text and the words around it
export function addTyped(key, text) {
    if (!isEnabled() || app.extensionManager.setting.get(LEARN) === "never") return
    if (!typed.has(key)) typed.set(key, new Set())
    for (const token of tokensOf(text)) typed.get(key).add(token.key)
}

export const forgetTyped = (key) => typed.delete(key)

function multilineTexts(prompt) {
    const result = []
    for (const { class_type, inputs } of Object.values(prompt)) {
        const definition = LiteGraph.registered_node_types[class_type]?.nodeData?.input
        const specs = { ...definition?.required, ...definition?.optional }
        for (const [name, value] of Object.entries(inputs)) {
            if (typeof value === "string" && specs[name]?.[1]?.multiline) result.push(value)
        }
    }
    return result
}

// The longest booru tag from a token, as { name, size }
function tagAt(text, tokens, i) {
    for (let size = Math.min(MAX_TAG_TOKENS, tokens.length - i); size; size--) {
        const { to } = tokens[i + size - 1]
        const found = text.slice(tokens[i].from, to)
        const tag = findTag(found) ?? (text[to] === ")" ? findTag(found + ")") : undefined)
        if (tag && tag.name.length > 2) return { name: tag.name, size }
    }
}

// The typed words and tags of a text. A tag is learned whole, and only if all of it was typed.
function typedIn(text, fieldTokens) {
    const clean = text.replace(/<[^>\n]*>/g, " ").replace(/\\([()])/g, "$1")
    const tokens = tokensOf(clean)
    const found = new Map()
    const others = []
    for (let i = 0; i < tokens.length;) {
        const { name, size } = tagAt(clean, tokens, i) ?? { size: 1 }
        if (tokens.slice(i, i + size).every(({ key }) => fieldTokens.has(key))) {
            if (name) found.set(name.toLowerCase(), name)
            else others.push(clean.slice(tokens[i].from, tokens[i].to))
        }
        i += size
    }
    return { found: new Map([...wordsOf(others.join(" ")), ...found]), tokens }
}

// The typed words that are still there when the prompt is queued
function learnTyped(prompt) {
    const own = multilineTexts(prompt).map((text) => text.trim()).filter((text) => text.length >= MIN_LENGTH)
    queued = [...new Set([...own, ...queued])].slice(0, MAX_QUEUED)
    const found = new Map()
    for (const fieldTokens of typed.values()) {
        const results = own.map((text) => typedIn(text, fieldTokens))
        for (const result of results) {
            for (const [key, word] of result.found) found.set(key, word)
            for (const { key } of result.tokens) fieldTokens.delete(key)
        }
    }
    if (!found.size || !isEnabled()) return
    change(() => {
        learn(entries(), found, "Typed")
        return true
    }).catch(showError)
}

export function learnQueuedPrompts() {
    const queuePrompt = api.queuePrompt
    api.queuePrompt = function (number, data) {
        learnTyped(data.output) // before Show Text gets the same words
        return queuePrompt.apply(this, arguments)
    }
}
