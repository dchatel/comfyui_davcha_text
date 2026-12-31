import { app } from "/scripts/app.js"
import { api } from "/scripts/api.js"
import { readFile, showError, writeFile } from "./files.js"

// The words of the prompts. "uses" is the number of different texts of its source with the word.
// "source" is "Generated" for a word only seen in Show Text, "Typed" otherwise.

const FILE = "words.json"
const LEARN = "DavchaText.LearnWords"
const MIN_LENGTH = 4
const MAX_TEXTS = 2000

export const MIN_USES = 2 // leaves out most of the typing mistakes

export const wordSettings = [
    {
        id: LEARN,
        category: ["DavchaText", "Suggestions", "LearnWords"],
        name: "Learn words",
        tooltip: "Typed: from the prompts that are queued. Generated: from Show Text.",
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
let texts = {} // hash of a text already counted -> its source
let pending = Promise.resolve()

export async function loadWords() {
    const data = await readFile(FILE, { words: [], texts: {} })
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

function wordsOf(text) {
    const result = new Map() // lower case -> as written
    for (const [token] of text.replace(/<[^>\n]*>/g, " ").matchAll(/[\p{L}\p{M}\p{N}_-]+/gu)) {
        const word = token.replace(/^[_-]+|[_-]+$/g, "")
        const key = word.toLowerCase()
        if (word.length < MIN_LENGTH || /\p{N}/u.test(word)) continue
        // A capital may only come from the start of a sentence
        if (!result.has(key) || word === key) result.set(key, word)
    }
    return result
}

function learnText(text, source, known) {
    const id = hash(text.trim())
    const before = texts[id]
    if (before === source || before === "Typed") return false
    delete texts[id] // the oldest ones come first
    texts[id] = source
    for (const [key, word] of wordsOf(text)) {
        let entry = known.get(key)
        if (!entry && before) continue // deleted since
        if (!entry) {
            entry = { word, source, uses: 0 }
            known.set(key, entry)
            words.push(entry)
        }
        const counted = entry.source === before
        if (source === "Typed") entry.source = source
        // Show Text often has the prompt that was just typed, with a few changes: don't count it twice
        if (!counted && entry.source === source) entry.uses++
        if (word === key) entry.word = word
    }
    return true
}

function learn(list, source) {
    const setting = app.extensionManager.setting.get(LEARN)
    if (setting === "never" || (source === "Generated" && setting !== "both")) return
    list = list.filter((text) => text.trim())
    if (!list.length) return
    change(() => {
        const known = new Map(words.map((entry) => [entry.word.toLowerCase(), entry]))
        const changed = list.filter((text) => learnText(text, source, known)).length > 0
        const ids = Object.keys(texts)
        for (const id of ids.slice(0, Math.max(0, ids.length - MAX_TEXTS))) delete texts[id]
        return changed
    }).catch(showError)
}

export function learnGenerated(list) {
    learn(list, "Generated")
}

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

export function learnQueuedPrompts() {
    const queuePrompt = api.queuePrompt
    api.queuePrompt = async function (number, data) {
        const result = await queuePrompt.apply(this, arguments)
        learn(multilineTexts(data.output), "Typed")
        return result
    }
}
