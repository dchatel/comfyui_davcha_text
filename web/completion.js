import { app } from "/scripts/app.js"
import {
    EditorView, acceptCompletion, autocompletion, closeCompletion, currentCompletions, keymap, moveCompletionSelection,
    pickedCompletion, setSelectedCompletion, startCompletion, tooltips,
} from "./codemirror.js"
import { booruSettings, findTag, hasStart, phrasesOf, searchTags } from "./booru.js"
import { openDialog } from "./dialog.js"
import { ENABLED, getField, getOption, isEnabled } from "./fields.js"
import { addSnippet, snippets } from "./snippets.js"
import { suggestTags } from "./tags.js"
import { MIN_USES, wordSettings, words } from "./words.js"

const AUTO_OPEN = "DavchaText.AutoOpen"
const ACCEPT = "DavchaText.Accept"
const SORT = "DavchaText.SortByName"
const MAX_ROWS = 500
const WORD = /[\p{L}\p{N}_-]+$/u

const setting = (id) => app.extensionManager.setting.get(id)

export const completionSettings = [
    {
        id: "DavchaText.Snippets",
        category: ["DavchaText", "Suggestions", "Snippets"],
        name: "Snippets and words",
        type: () => {
            const button = document.createElement("button")
            button.className = "davcha-text-button"
            button.textContent = "Edit snippets and words…"
            button.onclick = openDialog
            return button
        },
        defaultValue: null,
    },
    ...booruSettings,
    ...wordSettings,
    {
        id: ACCEPT,
        category: ["DavchaText", "Suggestions", "Accept"],
        name: "Accept a suggestion with",
        type: "combo",
        options: [
            { text: "Tab", value: "tab" },
            { text: "Enter", value: "enter" },
            { text: "Tab or Enter", value: "both" },
        ],
        defaultValue: "tab",
    },
    {
        id: AUTO_OPEN,
        category: ["DavchaText", "Suggestions", "AutoOpen"],
        name: "Open suggestions automatically",
        tooltip: "In the texts with Autocomplete on. Ctrl+Space opens them in any text.",
        type: "combo",
        options: [
            { text: "Never", value: 0 },
            { text: "After 1 letter", value: 1 },
            { text: "After 2 letters", value: 2 },
            { text: "After 3 letters", value: 3 },
        ],
        defaultValue: 3,
    },
    {
        id: ENABLED,
        category: ["DavchaText", "Suggestions", "Enabled"],
        name: "Enable autocompletion",
        tooltip: "Off: no suggestions, no options over the texts, and no words learned.",
        type: "boolean",
        defaultValue: true,
    },
    { id: SORT, name: "Sort the suggestions by name", type: "hidden", defaultValue: false },
]

function saveSelection(view) {
    closeCompletion(view)
    const { from, to } = view.state.selection.main
    addSnippet(view.state.sliceDoc(from, to))
}

// Replaces the whole phrase, which can be longer than the last word
const insert = (text, phrase) => (view, completion, from, to) => {
    const start = to - phrase.length
    view.dispatch({
        changes: { from: start, to, insert: text },
        selection: { anchor: start + text.length },
        annotations: pickedCompletion.of(completion),
        userEvent: "input.complete",
        scrollIntoView: true,
    })
}

// Parentheses alone would change the weight
const escape = (text) => text.replace(/[()]/g, "\\$&")

const withCapital = (text, typed) => typed[0] !== typed[0].toLowerCase() ? text[0].toUpperCase() + text.slice(1) : text

function suggestWords(typed, phrases, atStart) {
    const options = []
    const start = typed.toLowerCase()
    for (const { word, source, uses } of words) {
        const key = word.toLowerCase()
        const common = { detail: source, uses, sortable: true }
        if (source === "Typed" && (findTag(key) || key.includes(" "))) {
            const phrase = phrases.find((p) => atStart ? key.startsWith(p.key) : hasStart(key, p.key))
            if (!phrase) continue
            const label = key.startsWith(phrase.key) ? withCapital(word, phrase.typed) : word
            options.push({ ...common, label, apply: insert(escape(label), phrase) })
        } else if (typed && !atStart && uses >= MIN_USES && word.length >= typed.length + 2 && key.startsWith(start)) {
            options.push({ ...common, label: withCapital(word, typed) })
        }
    }
    return options.sort((a, b) => (b.detail === "Typed") - (a.detail === "Typed") || b.uses - a.uses || a.label.localeCompare(b.label))
}

function suggestBooru(phrases, atStart, shown) {
    return searchTags(phrases, atStart, (key) => shown.has(key)).map(({ tag, phrase, alias }) => {
        const label = tag.key.startsWith(phrase.key) ? withCapital(tag.name, phrase.typed) : tag.name
        return {
            label,
            displayLabel: alias ? `${alias} → ${label}` : label,
            detail: tag.source,
            sortable: true,
            apply: insert(escape(label), phrase),
        }
    })
}

const byName = (a, b) => a.label.localeCompare(b.label)

function suggest(context) {
    if (!isEnabled()) return null
    const { state, pos, explicit } = context
    if (!state.selection.main.empty) {
        return explicit ? { from: pos, filter: false, options: [{ label: "Save selection as snippet…", apply: saveSelection }] } : null
    }
    const minimum = getOption(getField(context.view), "autocomplete") ? setting(AUTO_OPEN) : 0
    const tags = explicit || minimum ? suggestTags(state, pos) : null
    if (tags) return tags
    const before = state.sliceDoc(state.doc.lineAt(pos).from, pos)
    const typed = before.match(WORD)?.[0] ?? ""
    let phrases = phrasesOf(before)
    // The last word of a tag can be shorter, as in "long h"
    const atStart = !explicit && !(minimum && Math.max(typed.length, phrases.at(-1)?.length ?? 0) >= minimum)
    if (atStart) phrases = minimum ? phrases.filter(({ key }) => key.includes(" ") && key.length > minimum) : []
    if (atStart && !phrases.length) return null

    // Any word of the name can be typed
    const start = typed.toLowerCase()
    const options = atStart ? [] : snippets
        .filter(({ name }) => ` ${name.toLowerCase()}`.split(/[^\p{L}\p{N}_-]+/u).some((word) => word.startsWith(start)))
        .map(({ name, text }) => ({ label: name, detail: "Snippet", apply: text, info: text }))
    options.push(...suggestWords(typed, phrases, atStart))
    const shown = new Set(options.filter(({ sortable }) => sortable).map(({ label }) => label.toLowerCase()))
    const booru = suggestBooru(phrases, atStart, shown)
    if (setting(SORT)) {
        options.sort(byName)
        booru.sort(byName)
    }
    options.push(...booru)
    if (explicit && !options.length) options.push({ label: "Edit snippets…", apply: openSnippets })
    return { from: pos - typed.length, filter: false, options }
}

function openSnippets(view) {
    closeCompletion(view)
    openDialog()
}

// CodeMirror adds an element per editor to the parent of the lists. In the body, which is a grid,
// they would cover the page.
const listParent = document.createElement("div")
listParent.style.cssText = "position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 1000"
document.body.append(listParent)

// CodeMirror shows the longest lists in parts, and only the keys go from one to the next
listParent.addEventListener("wheel", ({ target, deltaY }) => {
    const list = target.closest("ul")
    const view = EditorView.findFromDOM(document.activeElement)
    if (!list || !view) return
    const indexes = [...list.querySelectorAll("li[id]")].map((row) => Number(row.id.match(/\d+$/)[0]))
    const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 1
    const next = deltaY > 0 && atEnd ? indexes.at(-1) + 1 : deltaY < 0 && !list.scrollTop ? indexes[0] - 1 : -1
    if (next >= 0 && next < currentCompletions(view.state).length) view.dispatch({ effects: setSelectedCompletion(next) })
}, { passive: true })

const hasWords = (state) => currentCompletions(state).some(({ sortable }) => sortable)

// Ctrl+Space in the open list changes the order
function openOrSort(view) {
    if (hasWords(view.state)) app.extensionManager.setting.set(SORT, !setting(SORT))
    return startCompletion(view)
}

// The order is written under the list
function listClass(state) {
    if (!hasWords(state)) return "davcha-text-list"
    return "davcha-text-list " + (setting(SORT) ? "davcha-text-by-name" : "davcha-text-by-uses")
}

const isOpen = (view) => currentCompletions(view.state).length > 0

// CodeMirror ignores the keys right after the list opens: don't let Tab leave the text meanwhile
const accept = (key) => (view) => {
    if (!isOpen(view) || ![key, "both"].includes(setting(ACCEPT))) return false
    return acceptCompletion(view) || key === "tab"
}

export const completion = [
    keymap.of([
        { key: "Ctrl-Space", run: openOrSort },
        { key: "Escape", run: closeCompletion },
        { key: "ArrowDown", run: moveCompletionSelection(true) },
        { key: "ArrowUp", run: moveCompletionSelection(false) },
        { key: "PageDown", run: moveCompletionSelection(true, "page") },
        { key: "PageUp", run: moveCompletionSelection(false, "page") },
        { key: "Tab", run: accept("tab") },
        { key: "Enter", run: accept("enter") },
    ]),
    autocompletion({ override: [suggest], maxRenderedOptions: MAX_ROWS, defaultKeymap: false, icons: false, tooltipClass: listClass }),
    // Out of the node, which would cut the list
    tooltips({ parent: listParent, position: "fixed" }),
]
