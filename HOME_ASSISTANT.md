# Home Assistant data in Lua clockfaces

Getting data from HA is very simple and can be done as easy as: `ctx.getData("home_assistant", entity_id, fallback, cacheSeconds)`. The fallback defaults to nil and returned if entity is unreachable. Preview tool always returns the fallback, by the way. And `cacheSeconds` is there, because we clearly don't want to fetch new data every new frame.

| Entity | Returns |
| --- | --- |
| `media_player.*` | Object with `current_state` (string). Fields are `current_song` and `current_artist` (strings), `song_duration` and `current_position` (seconds), and `b64_artwork` (raw Base64 image). Missing fields are nil. All fields are optional and may vary by current playing media. |
| `todo.*` | Array of all todo items. Each item has `uid`, `summary`, and a boolean `checked` (`true` / `false`). Iterate with `ipairs`. |
| `calendar.*` | Object with `date` (`YYYY-MM-DD`) and an `events` array for that local day, sorted by start time. Each event has `summary`, `start_at` and `end_at` (Unix seconds, with an exclusive end), `start_time` (`HH:MM` in the PAPG host time zone), and `all_day` (boolean). |
| Other entities | State string, for example `"22.4"` or `"on"`. |

Have fun!

```lua
return {
  inputs = {
    { id = "player", type = "text", label = "Player entity", isSetting = true },
  },
  draw = function(ctx)
    local media = ctx.getData("home_assistant", ctx.inputs.player, nil, 10)
    ctx.paint.clear("#101010")
    if media and media.b64_artwork then
      ctx.paint.image({ base64 = media.b64_artwork }, 0, 0)
    end
    ctx.paint.text(media and media.current_song or "-", 0, ctx.height - 7)
  end,
}
```
