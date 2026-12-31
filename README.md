# comfyui_davcha_text

A better text editor for the multiline text widgets of ComfyUI, and a Show Text node.

## Installation

Clone this repository into `ComfyUI/custom_nodes` and restart ComfyUI:

```
cd ComfyUI/custom_nodes
git clone https://github.com/dchatel/comfyui_davcha_text
```

There are no extra dependencies.

## Text editor

Every editable multiline text widget of the graph uses [CodeMirror](https://codemirror.net),
with the classic nodes and with Nodes 2.0. Workflows don't change, and still open without this
pack.

- Each text has its own undo history (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z), which never touches the
  other texts or the graph. It is kept until the page is reloaded, even when the node goes off
  screen, is collapsed, or when the graph is undone.
- A text changed by something else, such as an undo of the graph or another extension, is one
  more step that can be undone. Changes that extensions make only while queuing are left out.
- Ctrl+F: find and replace. Ctrl+D: select the next occurrence.
- Alt+Up and Alt+Down, or Ctrl+Shift+Up and Ctrl+Shift+Down: move lines.
- Ctrl+Enter still queues the prompt.

Read-only texts, the properties panel and the expanded editor of ComfyUI keep the core text
area. The editor can be disabled in the settings, under *DavchaText*.

### Snippets

A snippet is a named text that can be inserted in any text widget.

- To save one, select a text, press Ctrl+Space and accept "Save selection as snippet…".
- To insert one, type the start of any word of its name, or press Ctrl+Space to see them all.
- To change or delete them, use "Edit snippets…" in the settings.

The settings, under DavchaText, also choose after how many letters the list opens by itself (3 by
default, or never) and whether Tab, Enter or both accept a suggestion (Tab by default).

The snippets are kept in `user/default/davcha_text/snippets.json` in the ComfyUI folder.

## Show Text

**Show Text** (`davcha/text`) shows the text it receives, and keeps it in the workflow saved in
the output files, also from inside a subgraph.

When ComfyUI-Custom-Scripts isn't installed, its Show Text nodes are replaced by this one when a
workflow is opened.

## Development

`web/codemirror.js` is built from `codemirror/`:

```
cd codemirror
npm install
npm run build
```

## License

MIT. `web/codemirror.js` contains CodeMirror 6, also under the MIT license.
