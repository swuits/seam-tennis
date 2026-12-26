package app.seam.export

import kotlin.math.max
import kotlin.math.min
import org.json.JSONArray
import org.json.JSONObject

/** Mirrors `RenderPlan` in src/domain/exportPlan.ts, which decides everything about the content. */
data class RenderPlan(
  val width: Int,
  val height: Int,
  val fps: Int,
  val bitrate: Int,
  val fill: Boolean,
  val captionStyle: CaptionStyle,
  val cuts: List<Cut>
) {
  data class CaptionStyle(val centerY: Float, val titleSize: Float, val detailSize: Float)
  data class Focus(val t: Double, val x: Double)
  data class Caption(val title: String, val detail: String)
  data class Cut(val part: Int, val from: Double, val to: Double, val focus: List<Focus>, val caption: Caption?)

  /** Where the source picture goes in the output, in output pixels. */
  data class Placement(val x: Double, val y: Double, val width: Double, val height: Double)

  /** Same as `placeFrame` in exportPlan.ts. */
  fun place(sourceWidth: Int, sourceHeight: Int, focusX: Double): Placement {
    val across = width.toDouble() / sourceWidth
    val down = height.toDouble() / sourceHeight
    val scale = if (fill) max(across, down) else min(across, down)
    val w = sourceWidth * scale
    val h = sourceHeight * scale
    val x = if (w > width) min(0.0, max(width - w, width / 2.0 - focusX * w)) else (width - w) / 2
    return Placement(x, (height - h) / 2, w, h)
  }

  companion object {
    /** Same as `focusAt` in exportPlan.ts. */
    fun focusAt(path: List<Focus>, t: Double): Double {
      val after = path.indexOfFirst { it.t >= t }
      if (after < 0) return path.lastOrNull()?.x ?: 0.5
      if (after == 0) return path[0].x
      val a = path[after - 1]
      val b = path[after]
      return a.x + (b.x - a.x) * (t - a.t) / (b.t - a.t)
    }

    fun parse(json: String): RenderPlan {
      val o = JSONObject(json)
      val style = o.getJSONObject("captionStyle")
      return RenderPlan(
        width = o.getInt("width"),
        height = o.getInt("height"),
        fps = o.getInt("fps"),
        bitrate = o.getInt("bitrate"),
        fill = o.getString("frame") == "fill",
        captionStyle = CaptionStyle(style.getDouble("centerY").toFloat(), style.getDouble("titleSize").toFloat(), style.getDouble("detailSize").toFloat()),
        cuts = o.getJSONArray("cuts").objects().map { cut ->
          Cut(
            part = cut.getInt("part"),
            from = cut.getDouble("from"),
            to = cut.getDouble("to"),
            focus = cut.getJSONArray("focus").objects().map { Focus(it.getDouble("t"), it.getDouble("x")) },
            caption = cut.optJSONObject("caption")?.let { Caption(it.getString("title"), it.getString("detail")) }
          )
        }
      )
    }

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
  }
}
