import { app } from "/scripts/app.js"

// The text widgets shown by the editors, and their options. An option is on unless the node has a
// property that says otherwise, so that it is saved in the workflow.

const fields = new WeakMap() // EditorView -> { key, nodeId, name }

export const setField = (view, field) => fields.set(view, field)
export const getField = (view) => fields.get(view)

// The node object changes when the graph is reloaded
const properties = ({ nodeId }) => app.canvas.graph?.getNodeById(nodeId)?.properties

const property = ({ name }, option) => `davcha_text.${name}.${option}`

export const getOption = (field, option) => properties(field)?.[property(field, option)] !== false

export function setOption(field, option, enabled) {
    const values = properties(field)
    if (enabled) delete values[property(field, option)]
    else values[property(field, option)] = false
}
