# Clockface Preview

[Open Clockface Preview](https://drun555.github.io/PAPG-Preview/)

Open [dist/index.html](dist/index.html) in a modern browser. The editor, Lua runtime, and example are bundled in the file. Edit the script and press Ctrl+Enter or ⌘+Enter to run it.

For `meta.displays = N`, Preview shows N screens in argument order (top to bottom, up to 16). The size controls apply to all screens.

The editor checks Lua syntax while you type and highlights the first error. Hover over an API field or method to read its description or signature. The same hints appear in completions. Press Ctrl+Space to open suggestions at the cursor, then use the arrow keys and Enter to select one.

The screen starts at 64 × 64 pixels. Set its width and height independently, from 1 to 1024 pixels. Declared controls appear below the display. The editor uses one local preview instance and keeps its draft, settings, and store in browser storage when available.

Drop assets onto **Files** to add them while keeping the script and cursor unchanged. Dropping assets onto the Lua editor also inserts a quoted Lua path such as `"./moon.png"` at the drop position. Drag an existing filename from **Files** into the editor to insert its relative path at the current text cursor. Use it with `ctx.paint.image("./moon.png", 0, 0)` and run the script. Assets are kept in this browser’s IndexedDB alongside the local editor draft.

Click **make a preview image** to save the displayed pixels at native resolution as `preview.png`. Multiple displays are stacked vertically. Taking another snapshot replaces the previous one.

Select **Export** to download the current Lua source and all listed assets in a ZIP named after `meta.title`. Preview asks for confirmation if `preview.png` or `meta.title` is missing. If the draft has no readable title, the filename is `clockface.zip`.

Use **Open existing clockface** below Export to open a ZIP containing `clockface.lua` at its root. Preview replaces the current draft and assets, resets the instance settings and store, and runs the imported script.

## Build

Keep `Engine/`, `Fonts/`, and `Preview/` next to each other. The build uses Node.js, npm, and Rust with the `wasm32-unknown-unknown` target. For rustup installations, run `rustup target add wasm32-unknown-unknown` once. Distribution-packaged Rust may also require LLVM’s LLD linker on PATH.

```sh
npm ci
npm run build
```

The build compiles the [shared Rust renderer](../Engine/README.md) to WebAssembly, embeds it in the Lua worker, and writes a standalone `dist/index.html`. See the [Lua API](../LUA_CLOCKFACES.md) and [engine contract](../ENGINE.md).

The interface uses React and [Pixelact UI](https://www.pixelactui.com/). The Button, Input, and Select sources are vendored under `src/vendor/pixelact`. The build embeds their Tailwind styles and the Press Start 2P font in the HTML.
