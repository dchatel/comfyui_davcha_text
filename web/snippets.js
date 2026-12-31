import { app } from "/scripts/app.js"
import { api } from "/scripts/api.js"

// Named texts, kept in the user folder of ComfyUI so that all the workflows share them
const FILE = "/userdata/" + encodeURIComponent("davcha_text/snippets.json")

export let snippets = [] // { name, text }

export async function loadSnippets() {
    const response = await api.fetchApi(FILE)
    if (response.status === 404) snippets = []
    else if (response.ok) snippets = await response.json()
    else throw new Error(`Could not read the snippets (${response.status})`)
}

async function storeSnippets(list) {
    const response = await api.fetchApi(`${FILE}?overwrite=true`, { method: "POST", body: JSON.stringify(list, null, 2) })
    if (!response.ok) throw new Error(`Could not save the snippets (${response.status})`)
    snippets = list
}

function showError(error) {
    app.extensionManager.toast.add({ severity: "error", summary: "Snippets", detail: error.message, life: 8000 })
}

export async function addSnippet(text) {
    const name = await app.extensionManager.dialog.prompt({
        title: "Save as snippet",
        message: "Name",
        defaultValue: text.trim().split(/\s+/).slice(0, 4).join(" "),
    })
    if (!name?.trim()) return
    try {
        await loadSnippets() // another tab may have changed them
        await storeSnippets([...snippets, { name: name.trim(), text }])
    } catch (error) {
        showError(error)
    }
}

function element(tag, properties = {}, ...children) {
    const result = Object.assign(document.createElement(tag), properties)
    result.append(...children)
    return result
}

function snippetRow({ name, text }) {
    const row = element("div", { className: "davcha-text-snippet" },
        element("input", { value: name, placeholder: "Name", ariaLabel: "Name" }),
        element("button", { type: "button", textContent: "Delete", onclick: () => row.remove() }),
        element("textarea", { value: text, placeholder: "Text", ariaLabel: "Text", rows: 3 }))
    return row
}

export async function editSnippets() {
    try {
        await loadSnippets()
    } catch (error) {
        return showError(error)
    }
    const list = element("div", { className: "davcha-text-snippets" }, ...snippets.map(snippetRow))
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
    const save = async () => {
        const incomplete = [...list.children].find((row) => [...row.querySelectorAll("input, textarea")].some((e) => !e.value.trim()))
        if (incomplete) {
            const field = [...incomplete.querySelectorAll("input, textarea")].find((e) => !e.value.trim())
            field.setCustomValidity("A snippet needs a name and a text")
            field.reportValidity()
            field.oninput = () => field.setCustomValidity("")
            return
        }
        try {
            await storeSnippets(rows())
            dialog.close()
        } catch (error) {
            showError(error)
        }
    }
    const cancel = () => {
        if (JSON.stringify(rows()) === initial || confirm("Discard the changes?")) dialog.close()
    }

    const dialog = element("dialog", { className: "davcha-text-dialog" },
        element("h2", { textContent: "Snippets" }),
        list,
        element("footer", {},
            element("button", { type: "button", textContent: "Add snippet", onclick: add }),
            element("button", { type: "button", textContent: "Cancel", onclick: cancel }),
            element("button", { type: "button", textContent: "Save", onclick: save })))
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
