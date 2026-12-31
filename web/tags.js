// How the prompts of some models name their references

const TAGS = [
    { name: "Picture ", model: "MiniMax H3" },
    { name: "image", model: "Qwen Image" },
    { name: "Subject ", model: "MiniMax H3" },
    { name: "Video ", model: "MiniMax H3" },
    { name: "Audio ", model: "MiniMax H3" },
]

// The number typed, or those of the text and the next one
function numbers(used, digits, name) {
    if (digits) return [Number(digits)]
    const count = Math.max(name ? 3 : 0, ...used) + 1
    return Array.from({ length: count }, (_, i) => i + 1)
}

// Null when the cursor is not after the start of a tag
export function suggestTags(state, pos) {
    const line = state.doc.lineAt(pos)
    const typed = line.text.slice(0, pos - line.from).match(/<(\p{L}*) ?(\d*)$/u)
    if (!typed) return null
    const [start, name, digits] = typed
    const from = pos - start.length
    // Also replaces the end of a tag that is being changed
    const to = pos + line.text.slice(pos - line.from).match(/^(?:\p{L}* ?\d*>)?/u)[0].length

    const text = state.sliceDoc(0, from) + state.sliceDoc(to)
    const tags = TAGS
        .map((tag) => ({ ...tag, used: [...text.matchAll(new RegExp(`<${tag.name}(\\d+)>`, "g"))].map((match) => Number(match[1])) }))
        .filter((tag) => tag.name.toLowerCase().startsWith(name.toLowerCase()))
    // The tags of the text first, then the others of the same model
    const models = new Set(tags.filter((tag) => tag.used.length).map((tag) => tag.model))
    const rank = (tag) => tag.used.length ? 0 : models.has(tag.model) ? 1 : 2
    const options = tags
        .sort((a, b) => rank(a) - rank(b))
        .flatMap((tag) => numbers(tag.used, digits, name).map((number) => ({ label: `<${tag.name}${number}>`, detail: tag.model })))
    return options.length ? { from, to, filter: false, options } : null
}
