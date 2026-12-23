# Computer-vision research: ball tracking, court detection, line calls (Dec 2026)

> **Status (personal build):** Seam Vision is live in `vision/`, built on the TennisProject
> stack (TrackNet ball tracker, 14-keypoint court detector, CatBoost bounces) plus Ultralytics
> YOLO11 for players. None of these has a license that allows shipping, which is fine for
> personal use. The permissive options below are the swap-ins if Seam ever goes public.

Goal: pick open-source building blocks for SwingVision-class features (automatic ball
tracking, bounce detection, line calls, shot placement and speed) that Seam can legally
ship in a commercial iOS app, and that run on the phone.

## Short answer

| Job | Use | License | Why |
|---|---|---|---|
| Ball detection / tracking | **WASB** ([nttcom/WASB-SBDT](https://github.com/nttcom/WASB-SBDT)), with **TrackNetV4** motion attention ([TrackNetV4/TrackNetV4](https://github.com/TrackNetV4/TrackNetV4)) as the upgrade path | MIT / MIT | WASB ships pretrained **tennis** weights and beats TrackNetV2 / MonoTrack across five sports (BMVC 2023). TrackNetV4 (ICASSP 2025) adds motion-attention maps that help with fast, blurry balls, and ships pretrained checkpoints trained on tennis datasets. |
| Court detection + homography | **tennis-court-detector** ([iroblesrazzaq/tennis-court-detector](https://github.com/iroblesrazzaq/tennis-court-detector)) | Apache-2.0 | 16 named keypoints (including off-frame corners), 11 lines and a pixel ↔ metre homography, exported as ONNX. Seam's camera is fixed, so this runs **once per match**. |
| Classical court fallback | [gchlebus/tennis-court-detection](https://github.com/gchlebus/tennis-court-detection) | BSD-3 | Line-based algorithm with no model. Useful as a cross-check and when the ML model is unsure. |
| On-device inference | [margelo/react-native-vision-camera](https://github.com/margelo/react-native-vision-camera) (9.7k★) + [margelo/react-native-fast-tflite](https://github.com/margelo/react-native-fast-tflite) (1.2k★) | MIT / MIT | Frame processors give the model every camera frame while recording. fast-tflite runs on the Neural Engine / GPU (Core ML delegate). |
| Bounce + hit evaluation | [David-dsv/tennis-bounce-hit-benchmark](https://github.com/David-dsv/tennis-bounce-hit-benchmark) | data CC BY 4.0, code MIT | Frame-exact bounce/hit labels and a scoring harness, so we can *measure* our detectors. The source videos are not included and have to be obtained separately. |
| Point-by-point stats reference | [JeffSackmann/tennis_MatchChartingProject](https://github.com/JeffSackmann/tennis_MatchChartingProject) | CC BY-NC-SA | Real charted points for testing the stats engine against pro matches. Non-commercial, so test fixtures only, never shipped. |

## Look, don't ship

These are valuable as references but **must not** be copied into Seam:

| Repo | Problem |
|---|---|
| [abdullahtarek/tennis_analysis](https://github.com/abdullahtarek/tennis_analysis) (920★) | No license, so all rights are reserved. It is also built on Ultralytics YOLO, which is **AGPL-3.0**. |
| [yastrebksv/TrackNet](https://github.com/yastrebksv/TrackNet), [TennisProject](https://github.com/yastrebksv/TennisProject), [TennisCourtDetector](https://github.com/yastrebksv/TennisCourtDetector) | No license. Its pretrained tennis weights can't be redistributed. |
| [iroblesrazzaq/RallyClip](https://github.com/iroblesrazzaq/RallyClip) | **AGPL-3.0.** It does the same job as our point detector (rally segmentation), which confirms the approach, but AGPL would force Seam's source open. |
| [qaz812345/TrackNetV3](https://github.com/qaz812345/TrackNetV3) | No clear license (NOASSERTION). It is also tuned for badminton shuttlecocks. |
| Any Ultralytics YOLOv5/v8/v11 model | AGPL-3.0 unless you buy an enterprise license. |

## How it fits Seam

```
 vision-camera (records video + frame processor @ 30-60 fps)
        │ every frame (resized to 288×512 on GPU with vision-camera-resize-plugin)
        ▼
 fast-tflite: WASB / TrackNetV4 → heatmap → ball (x, y, confidence) per frame
        │
        ▼                                  court detector (once, first clear frame)
 src/domain/vision/ (pure TS, unit-tested)  ◄──── homography: pixels ↔ court metres
   • Kalman smoothing + gap filling of the ball track
   • bounce = vertical-velocity sign flip near the ground plane
   • hit    = sharp direction change, fused with today's AUDIO strike detector
   • line call = bounce point mapped through the homography vs. ITF line positions
   • shot speed = distance between consecutive court positions / time
        │
        ▼
 existing scoring + stats + review (points, placement heatmaps, IN/OUT with confidence)
```

What we already have that this plugs straight into:
- **Audio strike detector.** A hit heard *and* seen is far more certain than either alone, so audio and vision get fused.
- **Point segmentation, review player, frame stepper and zoom.** The manual line-call UI becomes the "challenge" view for automatic calls.
- **Court geometry constants and the speed estimator** in `src/domain/video.ts`.

## Honest risks

1. **Model conversion.** WASB is PyTorch and TrackNetV4 is TensorFlow. Both convert to TFLite / Core ML, but each needs an accuracy check after conversion.
2. **Phone angle.** Public weights are trained mostly on high broadcast angles. A phone on the fence behind the baseline is a different view, so expect to fine-tune on our own labelled clips. That is the real cost of this feature.
3. **Battery and heat.** Running a model at 60 fps for 90 minutes is heavy. Plan to run it live at a lower rate (for example every other frame) and refine after the match.
4. **Expo Go.** vision-camera and fast-tflite are native modules, so the vision features need the full app (IPA / TestFlight), not Expo Go.

## Suggested order

1. Swap the recorder to vision-camera. Same segmented, crash-safe recording, plus frame access.
2. Run the court detector on the first frame and save the homography with the match.
3. Convert WASB tennis weights to TFLite. Measure frame rate and accuracy on recorded clips.
4. Build the pure-TS track → bounce → line-call pipeline, with tests on the benchmark labels.
5. Ship "assisted" line calls (shows a confidence, one tap to challenge) before fully automatic ones.
