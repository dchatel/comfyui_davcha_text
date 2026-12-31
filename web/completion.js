import { app } from "/scripts/app.js"
import {
    acceptCompletion, autocompletion, closeCompletion, currentCompletions, keymap, moveCompletionSelection,
    startCompletion, tooltips,
} from "./codemirror.js"
import { addSnippet, editSnippets, snippets } from "./snippets.js"

const AUTO_OPEN = "DavchaText.AutoOpen"
const ACCEPT = "DavchaText.Accept"
const WORD = /[\p{L}\p{N}_-]+$/u

const setting = (id) => app.extensionManager.setting.get(id)

export const completionSettings = [
    {
        id: "DavchaText.Snippets",
        category: ["DavchaText", "Suggestions", "Snippets"],
        name: "Snippets",
        type: () => {
            const button = document.createElement("button")
            button.className = "davcha-text-button"
            button.textContent = "Edit snippets…"
            button.onclick = editSnippets
            return button
        },
        defaultValue: null,
    },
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
        tooltip: "Ctrl+Space always opens them",
        type: "combo",
        options: [
            { text: "Never", value: 0 },
            { text: "After 1 letter", value: 1 },
            { text: "After 2 letters", value: 2 },
            { text: "After 3 letters", value: 3 },
        ],
        defaultValue: 3,
    },
]

function saveSelection(view) {
    closeCompletion(view)
    const { from, to } = view.state.selection.main
    addSnippet(view.state.sliceDoc(from, to))
}

function suggest(context) {
    const { state, pos, explicit } = context
    if (!state.selection.main.empty) {
        return explicit ? { from: pos, filter: false, options: [{ label: "Save selection as snippet…", apply: saveSelection }] } : null
    }
    const typed = state.sliceDoc(state.doc.lineAt(pos).from, pos).match(WORD)?.[0] ?? ""
    const minimum = setting(AUTO_OPEN)
    if (!explicit && (!minimum || typed.length < minimum)) return null

    // Any word of the name can be typed
    const start = typed.toLowerCase()
    const options = snippets
        .filter(({ name }) => ` ${name.toLowerCase()}`.split(/[^\p{L}\p{N}_-]+/u).some((word) => word.startsWith(start)))
        .map(({ name, text }) => ({ label: name, detail: "Snippet", apply: text, info: text }))
    if (explicit && !options.length) options.push({ label: "Edit snippets…", apply: openSnippets })
    return { from: pos - typed.length, filter: false, options }
}

function openSnippets(view) {
    closeCompletion(view)
    editSnippets()
}

// CodeMirror adds an element per editor to the parent of the lists. In the body, which is a grid,
// they would cover the page.
const listParent = document.createElement("div")
listParent.style.cssText = "position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 1000"
document.body.append(listParent)

const isOpen = (view) => currentCompletions(view.state).length > 0

// CodeMirror ignores the keys right after the list opens: don't let Tab leave the text meanwhile
const accept = (key) => (view) => {
    if (!isOpen(view) || ![key, "both"].includes(setting(ACCEPT))) return false
    return acceptCompletion(view) || key === "tab"
}

export const completion = [
    keymap.of([
        { key: "Ctrl-Space", run: startCompletion },
        { key: "Escape", run: closeCompletion },
        { key: "ArrowDown", run: moveCompletionSelection(true) },
        { key: "ArrowUp", run: moveCompletionSelection(false) },
        { key: "PageDown", run: moveCompletionSelection(true, "page") },
        { key: "PageUp", run: moveCompletionSelection(false, "page") },
        { key: "Tab", run: accept("tab") },
        { key: "Enter", run: accept("enter") },
    ]),
    autocompletion({ override: [suggest], defaultKeymap: false, icons: false, tooltipClass: () => "davcha-text-list" }),
    // Out of the node, which would cut the list
    tooltips({ parent: listParent, position: "fixed" }),
]
