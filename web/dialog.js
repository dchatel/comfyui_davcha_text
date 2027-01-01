import { showError } from "./files.js"
import { loadSnippets, snippets, storeSnippets } from "./snippets.js"
import { MIN_USES, loadWords, removeWords, words } from "./words.js"

function element(tag, properties = {}, ...children) {
    const result = Object.assign(document.createElement(tag), properties)
    result.append(...children)
    return result
}

const button = (textContent, onclick) => element("button", { type: "button", textContent, onclick })

function snippetRow({ name, text }) {
    const row = element("div", { className: "davcha-text-snippet" },
        element("input", { value: name, placeholder: "Name", ariaLabel: "Name" }),
        button("Delete", () => row.remove()),
        element("textarea", { value: text, placeholder: "Text", ariaLabel: "Text", rows: 3 }))
    return row
}

function snippetTab() {
    const list = element("div", { className: "davcha-text-scroll davcha-text-snippets" }, ...snippets.map(snippetRow))
    const rows = () => [...list.children].map((row) => ({
        name: row.querySelector("input").value.trim(),
        text: row.querySelector("textarea").value,
    }))
    const initial = JSON.stringify(rows())
    const add = () => {
        const row = snippetRow({ name: "", text: "" })
        list.append(row)
        row.querySelector("input").focus()
    }
    return {
        name: "Snippets",
        content: element("section", {}, list, element("div", {}, button("Add snippet", add))),
        changed: () => JSON.stringify(rows()) !== initial,
        emptyField: () => [...list.querySelectorAll("input, textarea")].find((field) => !field.value.trim()),
        save: () => storeSnippets(rows()),
    }
}

function wordTab() {
    const removed = new Set()
    const selected = new Set()
    let column = "uses"
    let descending = true

    const search = element("input", { type: "search", placeholder: "Search", ariaLabel: "Search", oninput: () => show() })
    const source = element("select", { ariaLabel: "Source", onchange: () => show() },
        ...["All sources", "Typed", "Generated"].map((text) => element("option", { textContent: text })))
    const remove = button("Delete selected", () => {
        for (const word of selected) removed.add(word)
        selected.clear()
        show()
    })
    const all = element("input", { type: "checkbox", ariaLabel: "Select all", onchange: () => {
        for (const { word } of visible()) all.checked ? selected.add(word) : selected.delete(word)
        show()
    } })
    const sortBy = (key) => () => {
        descending = key === column ? !descending : key === "uses"
        column = key
        show()
    }
    const headers = { word: "Word", source: "Source", uses: "Uses" }
    const headerButtons = Object.fromEntries(Object.entries(headers).map(([key, text]) => [key, button(text, sortBy(key))]))
    const body = element("tbody")

    const visible = () => words
        .filter((entry) => !removed.has(entry.word)
            && entry.word.toLowerCase().includes(search.value.trim().toLowerCase())
            && (source.selectedIndex === 0 || entry.source === source.value))
        .sort((a, b) => {
            const order = column === "uses" ? a.uses - b.uses : a[column].localeCompare(b[column])
            return (descending ? -order : order) || a.word.localeCompare(b.word)
        })
    const showSelection = () => {
        const list = visible()
        remove.disabled = !selected.size
        remove.textContent = selected.size ? `Delete selected (${selected.size})` : "Delete selected"
        all.checked = list.length > 0 && list.every(({ word }) => selected.has(word))
    }
    const show = () => {
        for (const key in headers) headerButtons[key].textContent = headers[key] + (key === column ? (descending ? " ▼" : " ▲") : "")
        body.replaceChildren(...visible().map(({ word, source, uses }) => {
            const box = element("input", { type: "checkbox", checked: selected.has(word), ariaLabel: word, onchange: () => {
                box.checked ? selected.add(word) : selected.delete(word)
                showSelection()
            } })
            return element("tr", {}, element("td", {}, box), ...[word, source, uses].map((text) => element("td", { textContent: text })))
        }))
        showSelection()
    }
    show()

    const table = element("table", {},
        element("thead", {}, element("tr", {}, element("th", {}, all), ...Object.values(headerButtons).map((b) => element("th", {}, b)))),
        body)
    return {
        name: "Words",
        content: element("section", {},
            element("div", { className: "davcha-text-toolbar" }, search, source, remove),
            element("div", { className: "davcha-text-scroll" }, table),
            element("p", { textContent: `Uses: the number of prompts the word was typed for, or of generated texts with it. It is suggested from ${MIN_USES} uses, or from the first for a booru tag.` })),
        changed: () => removed.size > 0,
        emptyField: () => undefined,
        save: () => removeWords(removed),
    }
}

export async function openDialog() {
    try {
        await Promise.all([loadSnippets(), loadWords()])
    } catch (error) {
        return showError(error)
    }
    const tabs = [snippetTab(), wordTab()]
    const tabButtons = tabs.map((tab) => button(tab.name, () => select(tab)))
    const select = (selected) => tabs.forEach((tab, i) => {
        tab.content.hidden = tab !== selected
        tabButtons[i].ariaPressed = String(tab === selected)
    })
    select(tabs[0])

    const save = async () => {
        for (const tab of tabs) {
            const field = tab.emptyField()
            if (!field) continue
            select(tab)
            field.setCustomValidity("A snippet needs a name and a text")
            field.reportValidity()
            field.oninput = () => field.setCustomValidity("")
            return
        }
        try {
            for (const tab of tabs) if (tab.changed()) await tab.save()
            dialog.close()
        } catch (error) {
            showError(error)
        }
    }
    const cancel = () => {
        if (!tabs.some((tab) => tab.changed()) || confirm("Discard the changes?")) dialog.close()
    }

    const dialog = element("dialog", { className: "davcha-text-dialog" },
        element("nav", {}, ...tabButtons),
        ...tabs.map((tab) => tab.content),
        element("footer", {}, button("Cancel", cancel), button("Save", save)))
    // On the window: deleting a snippet moves the focus out of the dialog
    const onKeydown = (e) => {
        e.stopPropagation() // keep the shortcuts of ComfyUI out
        if (e.key !== "Escape") return
        e.preventDefault() // the browser would close it without asking on the second Escape
        cancel()
    }
    window.addEventListener("keydown", onKeydown, true)
    dialog.addEventListener("close", () => {
        window.removeEventListener("keydown", onKeydown, true)
        dialog.remove()
    })
    // The settings behind would close, as for a click out of them
    for (const type of ["pointerdown", "focusin"]) dialog.addEventListener(type, (e) => e.stopPropagation())
    document.body.append(dialog)
    dialog.showModal()
}
