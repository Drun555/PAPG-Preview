# How to make a Clockface?

## Contents

- [Clockface fields](#clockface-fields)
- [Example](#example)
- [Context](#context)
- [Inputs](#inputs)
- [Drawing commands](#drawing-commands)
  - [Images](#images)
- [Bitmap text](#bitmap-text)
- [External data](#external-data)
- [Multiple displays](#multiple-displays)

## Clockface fields

A clockface is a Lua script that returns a table.

| Field | Purpose |
| --- | --- |
| `meta` | Watch face metadata. Set `title`, `description`, `author` (developer name), and `version` as strings. Set `displays` to the number of screens drawn together (positive integer, default 1). |
| `draw(ctx1, ...)` | Draw one frame across the declared displays. The engine aims for `targetFPS` and waits until the previous frame has finished sending to the display before calling `draw` again. |
| `targetFPS` | Target frames per second (e.g. `10`). Set to `0` to disable all automatic draws, including the first. If omitted, draw on first display, each new second, input, and resize. |
| `canvas` | Set a fixed pixel grid, e.g. `{ width = 64, height = 32 }`. Omit it to use the screen dimensions. |
| `inputs` | Declare the controls listed under [Inputs](#inputs). |
| `init(ctx)` | Run once before the first frame, after settings and stored data are available. |
| `on_input(ctx, id)` | Handle a changed value or button press before the next draw. |
| `destroy(ctx)` | Run when the face is unloaded. |

## Example

A seconds marker moves across the screen. Pressing a button flips its color and remembers the choice.

```lua
return {
  meta = {
    title = "Seconds Marker",
    description = "A vertical line tracks the seconds.",
    author = "Alex",
    version = "1.0",
  },

  inputs = {
    { id = "flip", type = "button", label = "Flip color", key = "F" },
  },

  on_input = function(ctx, id)
    if id == "flip" then
      ctx.store:set("amber", not ctx.store:get("amber", true))
    end
  end,

  draw = function(ctx)
    local x = math.floor(ctx.time.sec * (ctx.width - 1) / 59)
    local color = ctx.store:get("amber", true) and "#FFC04D" or "#FFFFFF"
    ctx.paint.clear("#101014")
    ctx.paint.line(x, 0, x, ctx.height - 1, color)
  end,
}
```

## Context

| Field | What it provides |
| --- | --- |
| `ctx.width`, `ctx.height` | Canvas dimensions in pixels. A fixed canvas is centered and scaled by the largest integer factor that fits. It requires a screen at least as large as the canvas. |
| `ctx.time` | Local date and time as `year`, `month` (1–12), `day` (1–31), `hour` (0–23), `min` and `sec` (0–59). `timestamp` is the same instant in Unix seconds. |
| `ctx:request_draw(delay_ms)` | Request one frame, even when `targetFPS = 0`. Omit the delay to request the next available frame. |
| `ctx.frame_count` | Number of completed frames since initialization. Inside the first `draw` it is `0`. |
| `ctx.elapsed_ms` | Milliseconds since initialization, measured with a monotonic clock and sampled at callback entry. |
| `ctx.paint` | Pixel drawing commands. See [Drawing commands](#drawing-commands). |
| `ctx.inputs` | Current control values by ID. See [Inputs](#inputs) for types and defaults. |
| `ctx.store` | Per-instance data that survives restarts. `get(key, default)` returns the fallback for a missing key. `set(key, value)` stores a string, number, or boolean. Passing `nil` deletes the key. Use string keys and Lua’s colon syntax, as in the example. |

## Inputs

Each entry in the clockface’s `inputs` array declares one control.

| Field | Description | Values |
| --- | --- | --- |
| `id` | Required. Identifies the control in `ctx.inputs[id]` and in calls to `on_input(ctx, id)`. | A string unique within the face, e.g. `"player"`. |
| `type` | Required. Selects the kind of control. | `"text"`, `"select"`, `"file"`, `"button"` |
| `label` | Required. The text shown beside the control or on the button. | A string, e.g. `"Media player"`. |
| `options` | Required for a select control. Lists the choices in display order. | A nonempty array of strings, e.g. `{ "Light", "Dark" }`. |
| `default` | Optional for text and select controls. Sets the initial value before the user saves a choice. | Any string for text, or one of the declared options for select. If omitted, text starts as `""` and select uses the first option. |
| `key` | Optional for buttons. Assigns a keyboard shortcut. | A key name such as `"F"`, `"Space"`, or `"ArrowLeft"`. |
| `isSetting` | Optional. Places the control in the collapsed **Settings** section when enabled. | `true` or `false` (default). |

Read text and select values as strings through `ctx.inputs[id]`. A file input holds an image resource handle after selection and `nil` beforehand. A button press passes its ID to `on_input` and has no stored value.

Buttons can declare an optional keyboard shortcut with `key`. Use a printable character (letters match regardless of case), `Space`, `Enter`, `Escape`, an arrow key such as `ArrowLeft`, or `F1`–`F12`.

## Drawing commands

Use `ctx.paint` inside `draw(ctx)`. Each frame starts black.

The top-left pixel is `(0, 0)` and the bottom-right pixel is `(ctx.width - 1, ctx.height - 1)`.

| Method | What it draws |
| --- | --- |
| `clear(color)` | Fills the whole canvas. |
| `pixel(x, y, color)` | Sets one pixel. |
| `line(x1, y1, x2, y2, color)` | Draws a one-pixel-wide line including both endpoints. |
| `rect(x, y, width, height, color)` | Draws a one-pixel border inside the rectangle. Both dimensions must be positive. |
| `fill_rect(x, y, width, height, color)` | Fills the rectangle. With positive dimensions, the last pixel is at `(x + width - 1, y + height - 1)`. A negative dimension extends the fill left or up from the given edge. |
| `circle(cx, cy, radius, color)` | Draws the outline of a circle centered at `(cx, cy)`. |
| `fill_circle(cx, cy, radius, color)` | Fills a circle. For both circle methods, a radius of `0` draws a single pixel. |

```lua
-- Inside draw(ctx)
local paint = ctx.paint
local w = ctx.width
local y = ctx.height - 6
local filled = ctx.time.sec * (w - 2) // 59

paint.clear("#101014")
paint.rect(0, y, w, 6, "#555568")
paint.fill_rect(1, y + 1, filled, 4, "#FFC04D")
```

### Images

`ctx.paint.image(resource, x, y)` places an image at its native size, with its top-left corner at `(x, y)`.

- Use a relative path such as `"./moon.png"` for a bundled image.
- For a file input, use `ctx.inputs[id]` and check for `nil` before drawing.
- Pass `{ base64 = encoded }` to use raw Base64-encoded image bytes. PNG and JPEG work across hosts.

`ctx.paint.image(resource, x, y, width, height)` scales the image to fill a rectangle and crops it from the center if needed. Pass both dimensions as positive integers.

```lua
local photo = ctx.inputs.photo
if photo then
  ctx.paint.image(photo, 0, 0, ctx.width, ctx.height)
end
```

## Bitmap text

`ctx.paint.text(text, x, y, options)` draws text with a transparent background. The options table is optional.

| Option | Default | Effect |
| --- | --- | --- |
| `font` | `"fixed-5x7"` | Selects a font from the list below. |
| `scale` | `1` | Enlarges each pixel by a positive integer factor. |
| `color` | `"#FFFFFF"` | Sets the glyph color. |
| `anchor` | `"top-left"` | Places the text block at `(x, y)`. Use `"center"` to subtract half the measured width and height, rounded down, from that point. |

`ctx.paint.measure_text(text, options)` returns width and height in pixels. Use the same `font` and `scale` for both calls. The width includes spaces and follows the longest line. Each line, even an empty one, adds one cell height. In Preview, you can also measure text outside `draw(ctx)`.

```lua
local style = { font = "fixed-bold-6x13", color = "#FFFFFF", anchor = "center" }
local width, height = ctx.paint.measure_text("12:45", style) -- 30 × 13
ctx.paint.text("12:45", ctx.width // 2, ctx.height // 2, style)
```
At `scale = 1`, each character occupies one cell.

| Lua `font` value | Cell size | Characters per 64 px line |
| --- | --- | ---: |
| `fixed-5x7` (default) | 5 × 7 px | 12 |
| `fixed-bold-6x13` | 6 × 13 px | 10 |
| `spleen-8x16` | 8 × 16 px | 8 |

The samples follow the table order from top to bottom. Each pixel is enlarged 3× to show the letter shapes.

![12:45, MON, ПН and Ёж in fixed-5x7, fixed-bold-6x13 and spleen-8x16](Fonts/specimen.png)

## External data

`ctx.getData("home_assistant", entityId, fallback, cacheSeconds)` reads a [Home Assistant entity](HOME_ASSISTANT.md). The refresh interval defaults to five seconds. Preview, pending reads and failed reads return the fallback.

### HTTP

Use `ctx.http.request(options)` to send one request from a callback such as `on_input`. It returns a handle immediately. Read `handle:result()` in `draw`. It returns `nil` while the request is pending and the same result table on subsequent reads. PAPG schedules a draw when the request completes.

```lua
local pending

return {
  inputs = {{id = "send", type = "button", label = "Send"}},
  on_input = function(ctx, id)
    if id == "send" then
      pending = ctx.http.request {
        url = "https://example.org/messages",
        method = "POST",
        headers = {["Content-Type"] = "application/json"},
        body = '{"message":"hello"}',
      }
    end
  end,
  draw = function(ctx)
    local response = pending and pending:result()
    local label = "Ready"
    if pending then
      label = response and (response.error or tostring(response.status)) or "Sending"
    end
    ctx.paint.text(label, 0, 0)
  end,
}
```

For a periodically refreshed GET or HEAD, call `ctx.http.poll(options, cacheSeconds)` in `draw`. It returns the latest result or `nil` during the initial fetch. The default interval is five seconds. Identical requests share a refresh worker, and changes schedule a draw.

```lua
local response = ctx.http.poll({url = "https://example.org/status.txt"}, 30)
local status = "Loading"
if response then
  status = response.error or (response.status == 200 and response.body or tostring(response.status))
end
ctx.paint.text(status, 0, 0)
```

Both calls take an absolute HTTP or HTTPS `url`, an optional `method` (default `"GET"`), a `headers` table mapping names to strings, and an optional Lua string `body`. Set `Content-Type` to match the body you send.

A completed HTTP exchange returns numeric `status`, raw string `body` and `headers`. Header names are lowercase and each maps to an array of values, for example `response.headers["content-type"][1]`. Redirects and HTTP error statuses are returned to the script. Transport failures, the six-second timeout and responses over 2 MiB return a table with an `error` string. Browser Preview, thumbnail rendering and archive validation return an offline error.

## Multiple displays

Multi-display support is in beta. Set `meta.displays` to the number of screens. PAPG passes one context per screen to `draw`, in host order.

```lua
return {
  meta = { displays = 2 },
  draw = function(ctx1, ctx2)
    ctx1.paint.clear("#101010")
    ctx1.paint.text(string.format("%02d:%02d", ctx1.time.hour, ctx1.time.min), 0, 0)
    ctx2.paint.clear("#101010")
    ctx2.paint.text(string.format("%02d", ctx2.time.sec), 0, 0)
  end,
}
```
