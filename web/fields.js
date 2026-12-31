import { app } from "/scripts/app.js"

// The text widgets shown by the editors, and their options. An option is off unless the node has a
// property for it, so that it is saved in the workflow.

export const ENABLED = "DavchaText.Autocompletion"
export const isEnabled = () => app.extensionManager.setting.get(ENABLED)

const fields = new WeakMap() // EditorView -> { key, nodeId, name }

export const setField = (view, field) => fields.set(view, field)
export const getField = (view) => fields.get(view)

// The node object changes when the graph is reloaded
const properties = ({ nodeId }) => app.canvas.graph?.getNodeById(nodeId)?.properties

const property = ({ name }, option) => `davcha_text.${name}.${option}`

export const getOption = (field, option) => properties(field)?.[property(field, option)] === true

export function setOption(field, option, enabled) {
    const values = properties(field)
    if (enabled) values[property(field, option)] = true
    else delete values[property(field, option)]
}
