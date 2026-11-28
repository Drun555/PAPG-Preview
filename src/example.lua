return {
  meta = { title = "Orbit" },
  inputs = {
    { id = "accent", type = "select", label = "Hand color",
      options = { "Silver", "Amber", "Ice" }, default = "Silver" },
  },

  draw = function(ctx)
    local p, t = ctx.paint, ctx.time
    local cx, cy = ctx.width // 2, ctx.height // 2
    local r = math.max(1, math.min(cx, cy) - 3)
    local colors = { Silver = "#d9d9d9", Amber = "#ffbe70", Ice = "#91d8ed" }
    local accent = colors[ctx.inputs.accent]

    local function point(turn, length)
      local a = turn * math.pi * 2
      return cx + math.floor(math.sin(a) * length + 0.5),
             cy - math.floor(math.cos(a) * length + 0.5)
    end

    p.clear("#141414")
    for i = 0, 59 do
      local x, y = point(i / 60, r)
      if i % 5 == 0 then
        local u, v = point(i / 60, r * 0.85)
        p.line(u, v, x, y, "#cfcfcf")
      else
        p.pixel(x, y, "#515151")
      end
    end

    local function hand(turn, length, color)
      local x, y = point(turn, r * length)
      p.line(cx, cy, x, y, color)
    end

    hand((t.hour + t.min / 60) / 12, 0.51, "#f0f0f0")
    hand(t.min / 60, 0.74, "#f0f0f0")
    hand(t.sec / 60, 0.89, accent)
    p.fill_circle(cx, cy, 1, accent)
  end,
}
