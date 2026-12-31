import { app } from "/scripts/app.js"
import {
    acceptCompletion, autocompletion, closeCompletion, currentCompletions, keymap, moveCompletionSelection,
    startCompletion, tooltips,
} from "./codemirror.js"
import { openDialog } from "./dialog.js"
import { ENABLED, getField, getOption, isEnabled } from "./fields.js"
import { addSnippet, snippets } from "./snippets.js"
import { suggestTags } from "./tags.js"
import { MIN_USES, wordSettings, words } from "./words.js"

const AUTO_OPEN = "DavchaText.AutoOpen"
const ACCEPT = "DavchaText.Accept"
const SORT = "DavchaText.SortByName"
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

function suggestWords(typed) {
    const start = typed.toLowerCase()
    const capital = typed[0] !== start[0]
    return words
        .filter(({ word, uses }) => uses >= MIN_USES && word.length >= typed.length + 2 && word.toLowerCase().startsWith(start))
        .sort((a, b) => (b.source === "Typed") - (a.source === "Typed") || b.uses - a.uses || a.word.localeCompare(b.word))
        .map(({ word, source }) => ({ label: capital ? word[0].toUpperCase() + word.slice(1) : word, detail: source }))
}

function suggest(context) {
    if (!isEnabled()) return null
    const { state, pos, explicit } = context
    if (!state.selection.main.empty) {
        return explicit ? { from: pos, filter: false, options: [{ label: "Save selection as snippet…", apply: saveSelection }] } : null
    }
    const minimum = getOption(getField(context.view), "autocomplete") ? setting(AUTO_OPEN) : 0
    const tags = explicit || minimum ? suggestTags(state, pos) : null
    if (tags) return tags
    const typed = state.sliceDoc(state.doc.lineAt(pos).from, pos).match(WORD)?.[0] ?? ""
    if (!explicit && (!minimum || typed.length < minimum)) return null

    // Any word of the name can be typed
    const start = typed.toLowerCase()
    const options = snippets
        .filter(({ name }) => ` ${name.toLowerCase()}`.split(/[^\p{L}\p{N}_-]+/u).some((word) => word.startsWith(start)))
        .map(({ name, text }) => ({ label: name, detail: "Snippet", apply: text, info: text }))
    if (typed) options.push(...suggestWords(typed))
    if (setting(SORT)) options.sort((a, b) => a.label.localeCompare(b.label))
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

const hasWords = (state) => currentCompletions(state).some(({ detail }) => detail === "Typed" || detail === "Generated")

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
    autocompletion({ override: [suggest], defaultKeymap: false, icons: false, tooltipClass: listClass }),
    // Out of the node, which would cut the list
    tooltips({ parent: listParent, position: "fixed" }),
]
