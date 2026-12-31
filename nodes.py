from comfy_api.latest import io, ComfyExtension


def find_node(workflow, unique_id):
    """Find a node of the workflow from its execution id, like "12:5" for node 5 of subgraph node 12."""
    subgraphs = {s["id"]: s for s in workflow.get("definitions", {}).get("subgraphs", [])}
    graph, node = workflow, None
    for node_id in unique_id.split(":"):
        if graph is None:
            return None
        node = next((n for n in graph["nodes"] if str(n["id"]) == node_id), None)
        if node is None:
            return None
        graph = subgraphs.get(node["type"])
    return node


class DavchaShowText(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="DavchaShowText",
            display_name="Show Text",
            category="davcha/text",
            description="Shows the text it receives, and keeps it in the workflow saved in the output files.",
            is_input_list=True,
            is_output_node=True,
            inputs=[io.String.Input("text", force_input=True)],
            outputs=[io.String.Output(display_name="text", is_output_list=True)],
            hidden=[io.Hidden.unique_id, io.Hidden.extra_pnginfo],
        )

    @classmethod
    def execute(cls, text):
        workflow = (cls.hidden.extra_pnginfo or {}).get("workflow")
        node = find_node(workflow, cls.hidden.unique_id) if workflow else None
        if node is not None:
            node["widgets_values"] = text
        return io.NodeOutput(text, ui={"text": text})


class TextExtension(ComfyExtension):
    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return [DavchaShowText]
