import { app } from "/scripts/app.js"
import {
    Annotation, EditorState, EditorView, defaultKeymap, drawSelection, history, historyKeymap,
    isolateHistory, keymap, moveLineDown, moveLineUp, pickedCompletion, placeholder, redo, search, searchKeymap,
} from "./codemirror.js"
import { completion, completionSettings } from "./completion.js"
import { openDialog } from "./dialog.js"
import { getOption, isEnabled, setField, setOption } from "./fields.js"
import { loadSnippets } from "./snippets.js"
import { addTyped, forgetTyped, learnQueuedPrompts, loadWords } from "./words.js"

// The core textarea stays in the page, hidden and in sync, since it is what ComfyUI and the other
// extensions read and write. The editor is placed right after it.

const SETTING = "DavchaText.Editor"
const SELECTOR = "textarea.comfy-multiline-input, [data-part='widget-textarea'] textarea"
const nativeValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")
const nativeSetRangeText = HTMLTextAreaElement.prototype.setRangeText

const fromTextarea = Annotation.define()
const editors = new Map() // textarea -> Editor
const editorOfView = new WeakMap()
const watched = new WeakSet() // textareas whose writes are intercepted
const savedStates = new Map() // widget key -> EditorState, to keep the history when the element goes away
let prompting = 0
let ready = false

// Identifies the widget of a textarea, whichever element shows it. Undefined outside the graph.
function findField(textarea) {
    const field = (nodeId, name) => ({ key: `${graph.id}:${nodeId}:${name}`, nodeId, name })
    const graph = app.canvas.graph
    if (!graph) return
    const host = textarea.closest("[data-node-id]")
    if (host) {
        const name = textarea.closest("[data-widget-name]")?.dataset.widgetName
        const inGraph = document.getElementById("graph-canvas-container")?.contains(host)
        return inGraph && name !== undefined ? field(host.dataset.nodeId, name) : undefined
    }
    for (const node of graph.nodes) {
        const widget = node.widgets?.find((w) => w.element === textarea)
        if (widget) return field(node.id, widget.name)
    }
}

function watchWrites(textarea) {
    if (watched.has(textarea)) return
    watched.add(textarea)
    // The core also overrides this property, on the element itself
    const { set } = Object.getOwnPropertyDescriptor(textarea, "value") ?? nativeValue
    Object.defineProperty(textarea, "value", {
        configurable: true,
        get: () => nativeValue.get.call(textarea),
        set(value) {
            set.call(textarea, value)
            editors.get(textarea)?.scheduleSync()
        },
    })
    textarea.setRangeText = (...args) => {
        nativeSetRangeText.apply(textarea, args)
        editors.get(textarea)?.scheduleSync()
    }
}

function createState(textarea) {
    return EditorState.create({
        doc: nativeValue.get.call(textarea),
        extensions: [
            history(),
            drawSelection(),
            EditorState.allowMultipleSelections.of(true),
            EditorView.lineWrapping,
            search({ top: true }),
            placeholder(textarea.placeholder),
            completion,
            // The history keymap only has it on Linux and macOS
            keymap.of([{ key: "Mod-Shift-z", run: redo, preventDefault: true }]),
            // Ctrl+Enter queues the prompt
            keymap.of([...historyKeymap, ...searchKeymap, ...defaultKeymap.filter((k) => k.key !== "Mod-Enter")]),
            // Browser extensions can take Alt+Up and Alt+Down
            keymap.of([
                { key: "Mod-Shift-ArrowUp", run: moveLineUp, preventDefault: true },
                { key: "Mod-Shift-ArrowDown", run: moveLineDown, preventDefault: true },
            ]),
            EditorView.contentAttributes.of(() => ({
                spellcheck: String(!!app.extensionManager.setting.get("Comfy.TextareaWidget.Spellcheck")),
            })),
            EditorView.updateListener.of((update) => editorOfView.get(update.view)?.onUpdate(update)),
        ],
    })
}

class Editor {
    constructor(textarea, field) {
        this.textarea = textarea
        this.field = field
        this.inVueNode = !textarea.classList.contains("comfy-multiline-input")

        const style = getComputedStyle(textarea)
        this.element = document.createElement("div")
        this.element.className = "davcha-text"
        this.element.classList.toggle("davcha-text-classic", !this.inVueNode)
        this.element.dataset.captureWheel = "true"
        this.element.style.setProperty("--davcha-text-font", style.fontFamily)
        this.element.style.setProperty("--davcha-text-line-height", style.lineHeight)
        this.element.style.setProperty("--davcha-text-padding", style.padding)

        // When the graph is reloaded, the new textarea may come before the old one goes
        const previous = [...editors.values()].find((e) => e.field.key === field.key)
        const state = previous?.view.state ?? savedStates.get(field.key) ?? createState(textarea)
        this.view = new EditorView({ state, parent: this.element })
        editorOfView.set(this.view, this)
        setField(this.view, field)
        this.addOptions()
        this.listen()
        this.attributes = new MutationObserver(() => this.place())
        this.attributes.observe(textarea, { attributes: true, attributeFilter: ["readonly", "disabled"] })
        this.place()
        this.sync()
    }

    // Read-only texts keep the core textarea
    place() {
        const editable = !this.textarea.readOnly && !this.textarea.disabled
        this.textarea.toggleAttribute("data-davcha-text", editable)
        this.element.hidden = !editable
        if (this.element.previousSibling !== this.textarea) this.textarea.after(this.element)
    }

    // Shown when the mouse moves over the field, and hidden while typing
    addOptions() {
        const { element, field } = this
        const boxes = [["autocomplete", "Autocomplete"], ["learn", "Learn"]].map(([option, text]) => {
            const label = document.createElement("label")
            const box = document.createElement("input")
            box.type = "checkbox"
            box.tabIndex = -1
            box.onchange = () => {
                setOption(field, option, box.checked)
                if (option === "learn" && !box.checked) forgetTyped(field.key)
            }
            label.append(box, text)
            return { option, label, box }
        })
        const edit = document.createElement("button")
        edit.type = "button"
        edit.tabIndex = -1
        edit.textContent = "Edit…"
        edit.title = "Edit snippets and words"
        edit.onclick = openDialog

        const options = document.createElement("div")
        options.className = "davcha-text-options"
        options.append(...boxes.map(({ label }) => label), edit)
        options.addEventListener("mousedown", (e) => e.preventDefault()) // keeps the focus in the text
        element.append(options)
        let position
        element.addEventListener("pointermove", (e) => {
            // The browser also sends it when the page changes under a mouse that doesn't move
            const moved = position !== (position = `${e.clientX},${e.clientY}`)
            if (!moved || !isEnabled() || element.classList.contains("davcha-text-hover")) return
            for (const { option, box } of boxes) box.checked = getOption(field, option)
            element.classList.add("davcha-text-hover")
        })
        const hide = () => element.classList.remove("davcha-text-hover")
        element.addEventListener("pointerleave", hide)
        for (const type of ["keydown", "input"]) this.view.contentDOM.addEventListener(type, hide)
    }

    // Only the words made by typing, not what is pasted, loaded or in a snippet
    onTyping(transaction) {
        const picked = transaction.annotation(pickedCompletion)
        if (picked ? picked.detail === "Snippet" : !transaction.isUserEvent("input.type")) return
        if (!getOption(this.field, "learn")) return
        const doc = transaction.newDoc
        transaction.changes.iterChangedRanges((fromA, toA, from, to) => {
            const text = doc.sliceString(from, to)
            // The rest of the word, when it is typed in one
            const before = /^[\p{L}\p{N}]/u.test(text) ? doc.sliceString(doc.lineAt(from).from, from).match(/[\p{L}\p{M}\p{N}_-]*$/u)[0] : ""
            const after = /[\p{L}\p{N}]$/u.test(text) ? doc.sliceString(to, doc.lineAt(to).to).match(/^[\p{L}\p{M}\p{N}_-]*/u)[0] : ""
            addTyped(this.field.key, before + text + after)
        })
    }

    listen() {
        const { element, textarea, view } = this
        // CodeMirror doesn't notice when the canvas zoom changes: measure again before it handles a click
        element.addEventListener("pointerdown", () => view.requestMeasure(), true)
        element.addEventListener("focusin", () => textarea.dispatchEvent(new Event("focus"))) // selects the node
        element.addEventListener("keydown", (e) => {
            if (e.defaultPrevented) e.stopPropagation()
        })
        for (const type of ["pointerdown", "pointermove", "pointerup"]) {
            element.addEventListener(type, (e) => {
                const middle = e.button === 1 || e.buttons & 4
                if (!middle) return e.stopPropagation()
                if (this.inVueNode) return
                if (type === "pointerdown") app.canvas.processMouseDown(e)
                else if (type === "pointermove") app.canvas.processMouseMove(e)
                else app.canvas.processMouseUp(e)
            })
        }
        element.addEventListener("contextmenu", (e) => {
            if (view.hasFocus) e.stopPropagation()
        })
        if (!this.inVueNode) element.addEventListener("wheel", (e) => this.onWheel(e), { passive: false })
    }

    // Same rules as the core textarea
    onWheel(e) {
        const { scrollHeight, clientHeight } = this.view.scrollDOM
        const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY)
        const trackpad = Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) < 50
        const gesture = trackpad && app.extensionManager.setting.get("LiteGraph.Pointer.TrackpadGestures")
        e.stopPropagation()
        if (!e.ctrlKey && !horizontal && !gesture && scrollHeight > clientHeight) return
        e.preventDefault()
        app.canvas.processMouseWheel(e)
    }

    onUpdate(update) {
        if (!update.docChanged || update.transactions.some((t) => t.annotation(fromTextarea))) return
        update.transactions.forEach((t) => this.onTyping(t))
        nativeValue.set.call(this.textarea, update.state.doc.toString())
        this.textarea.dispatchEvent(new Event("input", { bubbles: true }))
    }

    scheduleSync() {
        if (this.scheduled) return
        this.scheduled = true
        queueMicrotask(() => {
            this.scheduled = false
            if (editors.get(this.textarea) === this) this.sync()
        })
    }

    // Brings a text written by something else into the editor, as a step that can be undone
    sync() {
        // Extensions may write the final prompt in the widget and put the text back while queuing
        if (prompting) return
        const text = nativeValue.get.call(this.textarea)
        const old = this.view.state.doc.toString()
        if (text === old) return
        let from = 0
        while (from < text.length && text[from] === old[from]) from++
        let end = 0
        while (end < Math.min(text.length, old.length) - from && text.at(-1 - end) === old.at(-1 - end)) end++
        // Typing in the expanded editor of the core stays grouped like any typing
        const typing = document.activeElement?.tagName === "TEXTAREA"
        this.view.dispatch({
            changes: { from, to: old.length - end, insert: text.slice(from, text.length - end) },
            annotations: [fromTextarea.of(true), ...(typing ? [] : [isolateHistory.of("full")])],
        })
    }

    remove() {
        savedStates.set(this.field.key, this.view.state)
        this.attributes.disconnect()
        this.view.destroy()
        this.element.remove()
        this.textarea.removeAttribute("data-davcha-text")
    }
}

function removeEditor(textarea) {
    const editor = editors.get(textarea)
    editors.delete(textarea)
    editor.remove()
}

function addEditor(textarea) {
    const field = editors.has(textarea) ? undefined : findField(textarea)
    if (!field) return
    watchWrites(textarea)
    editors.set(textarea, new Editor(textarea, field))
}

function onPageChange(mutations) {
    for (const [textarea, editor] of [...editors]) {
        if (!textarea.isConnected) removeEditor(textarea)
        else if (editor.element.previousSibling !== textarea) editor.place()
    }
    for (const { addedNodes } of mutations) {
        for (const node of addedNodes) {
            if (!(node instanceof Element) || !node.isConnected) continue
            if (node.matches(SELECTOR)) addEditor(node)
            else node.querySelectorAll(SELECTOR).forEach(addEditor)
        }
    }
}

const observer = new MutationObserver(onPageChange)

function toggle(enabled) {
    observer.disconnect()
    if (enabled) {
        observer.observe(document.body, { childList: true, subtree: true })
        document.querySelectorAll(SELECTOR).forEach(addEditor)
    } else {
        for (const textarea of [...editors.keys()]) removeEditor(textarea)
    }
}

app.registerExtension({
    name: "comfyui_davcha_text.editor",
    settings: [
        ...completionSettings,
        {
            id: SETTING,
            category: ["DavchaText", "Editor", "Enabled"],
            name: "Use the text editor in multiline text widgets",
            type: "boolean",
            defaultValue: true,
            onChange: (enabled) => ready && toggle(enabled),
        },
    ],
    async setup() {
        const link = document.createElement("link")
        link.rel = "stylesheet"
        link.href = new URL("./editor.css", import.meta.url).href
        document.head.append(link)

        const graphToPrompt = app.graphToPrompt
        app.graphToPrompt = async function () {
            prompting++
            try {
                return await graphToPrompt.apply(this, arguments)
            } finally {
                prompting--
                if (!prompting) for (const editor of editors.values()) editor.sync()
            }
        }

        // The canvas keeps the browser from moving the focus out of the editor
        document.addEventListener("mousedown", (e) => {
            const focused = document.activeElement?.closest(".davcha-text")
            if (focused && !focused.contains(e.target) && !e.target.closest(".davcha-text-list")) document.activeElement.blur()
        }, true)

        ready = true
        toggle(app.extensionManager.setting.get(SETTING))
        learnQueuedPrompts()
        await Promise.all([loadSnippets(), loadWords()])
    },
})
