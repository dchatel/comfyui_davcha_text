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

### Suggestions

The list opens with Ctrl+Space, and Tab accepts a suggestion. The source of each suggestion is on its
right.

When the mouse moves over a text, its options are shown at the bottom right. They are off by
default, and saved in the workflow:

- **Autocomplete**: the list also opens by itself in this text, after 3 letters or `<`.
- **Learn**: the words typed in this text are learned.
- **Edit…** opens the window of the snippets and words, also found in the settings.

The number of letters and the key that accepts a suggestion can be changed in the settings, under
*DavchaText*. "Enable autocompletion" turns all of this off: the list, the options over the texts, and
the learning of words. The editor stays.

#### Snippets

A snippet is a named text that can be inserted in any text widget.

- To save one, select a text, press Ctrl+Space and accept "Save selection as snippet…".
- To insert one, type the start of any word of its name, or press Ctrl+Space to see them all.
- To change or delete them, use "Edit…".

#### Words

Words of 4 letters or more are learned, and suggested from 2 uses:

- **Typed**: the words typed in the texts with "Learn" on, or accepted from the list, that are still in the
  prompt when it is queued. Texts that are pasted or loaded are not learned.
- **Generated**: the words of Show Text that don't come from a text of the prompt. Such a word
  becomes "Typed" once it is typed.

The most used words come first, the typed ones before the generated ones. In the open list,
Ctrl+Space sorts by name instead, and back.

"Edit…" shows all the words with their source and uses, and can delete them. A
deleted word can be learned again from new prompts. The setting "Learn words" chooses what is
learned: typed and generated words, typed ones, or none.

The snippets and the words stay on this machine, in `user/default/davcha_text/` in the ComfyUI
folder.

#### Danbooru and e621 tags

"Danbooru tags" and "e621 tags" in the settings add the tags of these sites to the list, without
underscores. Both are off by default. The tags are files of this pack: nothing is downloaded.

- Any word of a tag can be typed: `hair` finds `long hair`, and `long h` too. The exact tag comes
  first, then the most used ones, then those with a matching alias, shown as `hires → highres`.
- They come after the snippets and the words. "Maximum number of tags" limits them, 100 by default.
- Parentheses are escaped, as in `fate \(series\)`, so that they don't change the weight.
- In a text with "Learn" on, a typed or accepted tag is learned whole, and is "Typed" from its first
  use.

Tags that sexualize minors are left out.

#### References

After `<`, the list has the names that some models give to their references: `<Picture 1>`,
`<Subject 1>`, `<Video 1>` and `<Audio 1>` for MiniMax H3, `<image1>` for Qwen Image 2.1. Those already
in the text come first, up to the next number.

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

`web/booru/` is built by `booru/build.py` from the `danbooru.csv` and `e621.csv` of
[a1111-sd-webui-tagcomplete](https://github.com/DominikDoom/a1111-sd-webui-tagcomplete).

## License

MIT. `web/codemirror.js` contains CodeMirror 6, also under the MIT license,
and `web/booru/` the tag lists of a1111-sd-webui-tagcomplete, whose MIT license is next to them.
