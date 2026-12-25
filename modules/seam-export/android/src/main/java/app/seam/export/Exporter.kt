package app.seam.export

import android.content.Context
import android.graphics.Matrix
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.Size
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File

/** Carries out a render plan with Media3. Everything here runs on the main thread, as Media3 asks. */
@OptIn(UnstableApi::class)
class Exporter(
  private val context: Context,
  private val plan: RenderPlan,
  private val sources: Map<Int, Uri>,
  private val output: File,
  private val onProgress: (Double) -> Unit,
  private val onEnd: (Throwable?) -> Unit
) {
  private val main = Handler(Looper.getMainLooper())
  private var transformer: Transformer? = null
  private var hasEnded = false

  fun start() {
    main.post {
      if (hasEnded) return@post
      try {
        output.delete()
        val made = Transformer.Builder(context)
          .setVideoMimeType(MimeTypes.VIDEO_H264)
          .setAudioMimeType(MimeTypes.AUDIO_AAC)
          .setEncoderFactory(
            DefaultEncoderFactory.Builder(context)
              .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(plan.bitrate).build())
              .build()
          )
          .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) = end(null)
            override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) = end(exportException)
          })
          .build()
        transformer = made
        made.start(composition(), output.absolutePath)
        watch(made)
      } catch (e: Exception) {
        end(e)
      }
    }
  }

  fun cancel() {
    main.post {
      if (hasEnded) return@post
      transformer?.cancel()
      end(CancelledException())
    }
  }

  private fun end(error: Throwable?) {
    if (hasEnded) return
    hasEnded = true
    if (error != null) output.delete()
    onEnd(error)
  }

  private fun watch(running: Transformer) {
    if (hasEnded) return
    val holder = ProgressHolder()
    if (running.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) onProgress(holder.progress / 100.0)
    main.postDelayed({ watch(running) }, PROGRESS_MS)
  }

  private fun composition(): Composition {
    val items = plan.cuts.map { cut ->
      val uri = sources[cut.part] ?: throw IllegalStateException("Video part ${cut.part + 1} isn’t on this phone.")
      val clip = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(ms(cut.from)).setEndPositionMs(ms(cut.to)).build()
      EditedMediaItem.Builder(MediaItem.Builder().setUri(uri).setClippingConfiguration(clip).build())
        .setEffects(Effects(emptyList(), effectsFor(cut)))
        .build()
    }
    // Asks for both tracks, so a part recorded without sound is silent instead of ending the export.
    val sequence = EditedMediaItemSequence.Builder(setOf(C.TRACK_TYPE_AUDIO, C.TRACK_TYPE_VIDEO)).addItems(items).build()
    return Composition.Builder(sequence).setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build()
  }

  private fun effectsFor(cut: RenderPlan.Cut): List<Effect> = buildList {
    add(FrameDropEffect.createDefaultFrameDropEffect(plan.fps.toFloat()))
    add(Framing(plan, cut))
    cut.caption?.let { add(OverlayEffect(listOf(BitmapOverlay.createStaticBitmapOverlay(CaptionBitmap.make(it, plan.captionStyle, plan.width, plan.height))))) }
  }

  private fun ms(seconds: Double): Long = Math.round(seconds * 1000)

  class CancelledException : Exception("Cancelled.")

  private companion object {
    const val PROGRESS_MS = 250L
  }
}

/** Scales and moves the picture into the output frame, following the plan's focus over time. */
@OptIn(UnstableApi::class)
private class Framing(private val plan: RenderPlan, private val cut: RenderPlan.Cut) : MatrixTransformation {
  private var source = Size(1, 1)
  /** Frame times may count from the start of the whole video, so measure from this cut's first frame. */
  private var firstUs: Long? = null

  override fun configure(inputWidth: Int, inputHeight: Int): Size {
    source = Size(inputWidth, inputHeight)
    return Size(plan.width, plan.height)
  }

  override fun getMatrix(presentationTimeUs: Long): Matrix {
    val first = firstUs ?: presentationTimeUs.also { firstUs = it }
    val focus = RenderPlan.focusAt(cut.focus, (presentationTimeUs - first) / 1e6)
    val to = plan.place(source.width, source.height, focus)
    // The picture and the frame both span -1 to 1 here, whatever their size in pixels.
    return Matrix().apply {
      postScale((to.width / plan.width).toFloat(), (to.height / plan.height).toFloat())
      postTranslate(((2 * to.x + to.width) / plan.width - 1).toFloat(), 0f)
    }
  }
}
