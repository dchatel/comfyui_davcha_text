import { app } from "/scripts/app.js"
import { readFile, showError, writeFile } from "./files.js"

const FILE = "snippets.json"

export let snippets = [] // { name, text }

export async function loadSnippets() {
    snippets = await readFile(FILE, [])
}

export async function storeSnippets(list) {
    await writeFile(FILE, list)
    snippets = list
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
