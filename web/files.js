import { app } from "/scripts/app.js"
import { api } from "/scripts/api.js"

// Kept in the user folder of ComfyUI, so that all the workflows share them
const url = (name) => "/userdata/" + encodeURIComponent(`davcha_text/${name}`)

export async function readFile(name, fallback) {
    const response = await api.fetchApi(url(name))
    if (response.status === 404) return fallback
    if (!response.ok) throw new Error(`Could not read ${name} (${response.status})`)
    return response.json()
}

export async function writeFile(name, data) {
    const response = await api.fetchApi(`${url(name)}?overwrite=true`, { method: "POST", body: JSON.stringify(data, null, 1) })
    if (!response.ok) throw new Error(`Could not save ${name} (${response.status})`)
}

export function showError(error) {
    app.extensionManager.toast.add({ severity: "error", summary: "Davcha Text", detail: error.message, life: 8000 })
}
