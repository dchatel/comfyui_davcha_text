import { app } from "/scripts/app.js"
import { ComfyWidgets } from "/scripts/widgets.js"
import { learnGenerated } from "./words.js"

const TYPE = "DavchaShowText"
const OLD_TYPE = "ShowText|pysssss"

function show(node, texts) {
    for (const widget of node.widgets ?? []) widget.onRemove?.()
    if (node.widgets) node.widgets.length = 0
    texts.forEach((text, i) => {
        const { widget } = ComfyWidgets.STRING(node, `text_${i}`, ["STRING", { multiline: true }], app)
        widget.element.readOnly = true
        widget.options.read_only = true
        // Saved in the workflow, but not sent as an input of the node
        widget.options.serialize = false
        widget.value = text
    })
    const [width, height] = node.computeSize()
    node.setSize([Math.max(width, node.size[0]), Math.max(height, node.size[1])])
    app.canvas.setDirty(true, true)
}

// Show Text from ComfyUI-Custom-Scripts, when that pack isn't installed
function convertOldNodes(workflow) {
    if (OLD_TYPE in LiteGraph.registered_node_types) return
    for (const graph of [workflow, ...(workflow?.definitions?.subgraphs ?? [])]) {
        for (const node of graph?.nodes ?? []) {
            if (node.type !== OLD_TYPE) continue
            node.type = TYPE
            node.properties = { ...node.properties, "Node name for S&R": TYPE }
            delete node.properties.cnr_id
            delete node.properties.ver
        }
    }
}

app.registerExtension({
    name: "comfyui_davcha_text.show_text",
    setup() {
        const loadGraphData = app.loadGraphData
        app.loadGraphData = function (workflow, ...args) {
            convertOldNodes(workflow)
            return loadGraphData.call(this, workflow, ...args)
        }
    },
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== TYPE) return
        const onExecuted = nodeType.prototype.onExecuted
        nodeType.prototype.onExecuted = function (output) {
            onExecuted?.apply(this, arguments)
            show(this, output.text)
            learnGenerated(output.text)
        }
        const configure = nodeType.prototype.configure
        nodeType.prototype.configure = function (data) {
            // The core drops the values it has no widget for while configuring
            const texts = (data.widgets_values ?? []).flat()
            configure.apply(this, arguments)
            if (texts.length) show(this, texts)
        }
    },
})
