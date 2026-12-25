package app.seam.export

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import kotlin.math.max
import kotlin.math.min

/** The caption plate on a see-through picture the size of the video. Matches caption.web.ts. */
object CaptionBitmap {
  private const val MAX_WIDTH = 0.86f
  private const val PAD_X = 0.7f
  private const val PAD_Y = 0.45f
  private const val GAP = 0.25f

  fun make(caption: RenderPlan.Caption, style: RenderPlan.CaptionStyle, width: Int, height: Int): Bitmap {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val title = fitted(caption.title, Typeface.DEFAULT_BOLD, style.titleSize, width, Color.rgb(0xE1, 0xF5, 0x3E))
    val detail = fitted(caption.detail, Typeface.DEFAULT, style.detailSize, width, Color.WHITE)
    val size = title.textSize
    val boxWidth = max(title.measureText(caption.title), detail.measureText(caption.detail)) + size * PAD_X * 2
    val boxHeight = size * (1 + GAP) + detail.textSize + size * PAD_Y * 2
    val top = style.centerY - boxHeight / 2
    val left = (width - boxWidth) / 2
    val plate = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(199, 11, 12, 14) }
    canvas.drawRoundRect(RectF(left, top, left + boxWidth, top + boxHeight), size * 0.4f, size * 0.4f, plate)
    draw(canvas, caption.title, title, width, top + size * (PAD_Y + 0.5f))
    draw(canvas, caption.detail, detail, width, top + size * (PAD_Y + 1 + GAP) + detail.textSize / 2)
    return bitmap
  }

  /** Long names shrink to fit instead of being cut off. */
  private fun fitted(text: String, face: Typeface, px: Float, width: Int, ink: Int): Paint =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = face
      color = ink
      textAlign = Paint.Align.CENTER
      textSize = px
      textSize = px * min(1f, width * MAX_WIDTH / max(1f, measureText(text)))
    }

  private fun draw(canvas: Canvas, text: String, paint: Paint, width: Int, middle: Float) {
    canvas.drawText(text, width / 2f, middle - (paint.ascent() + paint.descent()) / 2, paint)
  }
}
