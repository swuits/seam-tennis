# Roadmap

## Next: computer vision (agreed to come later; see [CV-RESEARCH.md](CV-RESEARCH.md) for the vetted open-source stack)
- **Ball tracking:** an on-device detector (e.g. a small YOLO model via `react-native-fast-tflite` / ONNX in a frame processor) plus a court homography from the four corners of the court.
- **Automatic line calls:** project the bounce frame onto the court model. The review screen's frame stepper and zoom already provide the manual workflow.
- **Automatic shot speed and placement:** reuse the same homography. Today's two-tap estimator becomes the fallback.
- **Auto-scoring:** combine the audio point detector with the ball-tracking winner side.

## Then
- Apple Watch / Wear OS remote: score from the wrist, with haptic score taps
- Doubles server rotation and player stats
- Vertical highlight export (rendered MP4) for social
- Swing analysis with pose estimation (MediaPipe) for practice video
- Rating integrations (UTR / WTN) where public APIs allow
- Pickleball and padel scoring modes (the scoring engine is format-driven)
