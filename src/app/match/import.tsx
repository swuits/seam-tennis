/**
 * Import a recorded match: pick a video, say who's who and who served first, and Seam Vision
 * scores every point from the footage.
 */
import { router } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { FormatPicker, SurfacePicker } from "@/components/match/MatchSetup";
import { Button } from "@/components/ui/Button";
import { Field, Segmented } from "@/components/ui/Controls";
import { Card, Screen, Section } from "@/components/ui/Screen";
import { Em, Eyebrow } from "@/components/ui/Type";
import { buildFormat, Preset } from "@/domain/formatPresets";
import { describeImport } from "@/domain/importEstimate";
import { Surface } from "@/domain/lore";
import { FinalSetRule, Side } from "@/domain/types";
import { useAuth } from "@/lib/auth";
import { buzz } from "@/lib/feedback";
import { importRecordedMatch } from "@/lib/importMatch";
import { PickedVideo, pickVideo, PickSource } from "@/lib/video/pickVideo";
import { useAppStore } from "@/store/useAppStore";
import Animated from "react-native-reanimated";
import { Enter } from "@/components/ui/Enter";
import { useTheme } from "@/theme";
import { fadeIn, fadeOut, arrivals } from "@/theme/motion";

function Preview({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.muted = true;
  });
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      style={styles.preview}
      accessibilityLabel="Preview of the chosen video"
    />
  );
}

export default function ImportMatch() {
  const t = useTheme();
  const { session } = useAuth();
  const settings = useAppStore((s) => s.settings);
  const [video, setVideo] = useState<PickedVideo | null>(null);
  const [picking, setPicking] = useState(false);
  const [myName, setMyName] = useState(settings.myName || "");
  const [opponent, setOpponent] = useState("");
  const [firstServer, setFirstServer] = useState<Side>("me");
  const [preset, setPreset] = useState<Preset>("standard");
  const [noAd, setNoAd] = useState(false);
  const [finalSet, setFinalSet] = useState<FinalSetRule>("tiebreak");
  const [surface, setSurface] = useState<Surface | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const choose = async (source: PickSource): Promise<void> => {
    setError(undefined);
    setPicking(true);
    try {
      const picked = await pickVideo(source);
      if (picked) setVideo(picked);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open that video.");
    } finally {
      setPicking(false);
    }
  };

  const start = async (): Promise<void> => {
    if (!video) return setError("Choose a video first.");
    if (!opponent.trim())
      return setError("Add the other player’s name so the score reads right.");
    setBusy(true);
    setError(undefined);
    try {
      const match = await importRecordedMatch({
        video,
        myName,
        opponentName: opponent,
        format: buildFormat(preset, noAd, finalSet),
        firstServer,
        surface,
      });
      buzz("set");
      router.replace({ pathname: "/match/[id]", params: { id: match.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import that video.");
      setBusy(false);
    }
  };

  const native = Platform.OS !== "web";
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <Eyebrow>Import a recording</Eyebrow>
      <Text
        accessibilityRole="header"
        style={[t.type.title, { marginTop: 4, marginBottom: 8 }]}
      >
        Score it <Em>from the tape.</Em>
      </Text>
      <Text
        style={[t.type.body, { color: t.color.textMuted, marginBottom: 16 }]}
      >
        Choose a match you filmed. Seam Vision follows the ball, finds every
        point and keeps the score, so you don’t have to.
      </Text>

      {video ? (
        <Enter key={video.uri} arrival={arrivals.screen}>
          <Card style={{ padding: 0, overflow: "hidden", marginBottom: 16 }}>
            <Preview uri={video.uri} />
            <View style={{ padding: 14, gap: 4 }}>
              <Text style={t.type.bodyStrong} numberOfLines={1}>
                {video.name}
              </Text>
              <Text style={t.type.small}>
                {describeImport(video.durationSec, video.sizeBytes)}
              </Text>
              <View style={{ flexDirection: "row", marginTop: 8 }}>
                <Button
                  label="Choose another"
                  variant="ghost"
                  size="sm"
                  onPress={() => setVideo(null)}
                  testID="import-change"
                />
              </View>
            </View>
          </Card>
        </Enter>
      ) : (
        <Animated.View entering={fadeIn}>
          <Card style={{ marginBottom: 16, gap: 10 }}>
            <Text style={t.type.bodyStrong}>Which video?</Text>
            <Text style={t.type.small}>
              Best: filmed from behind a baseline, the whole court in view,
              phone steady. A TV broadcast works too.
            </Text>
            {native ? (
              <>
                <Button
                  label={picking ? "Opening…" : "From Photos"}
                  onPress={() => choose("photos")}
                  disabled={picking}
                  testID="import-photos"
                />
                <Button
                  label="From Files"
                  variant="secondary"
                  onPress={() => choose("files")}
                  disabled={picking}
                  testID="import-files"
                />
              </>
            ) : (
              <Button
                label={picking ? "Opening…" : "Choose a video file"}
                onPress={() => choose("files")}
                disabled={picking}
                testID="import-files"
              />
            )}
          </Card>
        </Animated.View>
      )}

      <Section title="Players">
        <Field
          label="You (or player 1)"
          value={myName}
          onChangeText={setMyName}
          placeholder="Me"
          autoComplete="name"
          testID="import-me"
        />
        <Field
          label="Opponent (or player 2)"
          value={opponent}
          onChangeText={(v) => {
            setOpponent(v);
            setError(undefined);
          }}
          placeholder="e.g. Alex"
          testID="import-opponent"
        />
      </Section>

      <Section title="Who served first?">
        <Segmented<Side>
          label="First server"
          value={firstServer}
          onChange={setFirstServer}
          options={[
            { value: "me", label: myName || "Me" },
            { value: "opp", label: opponent || "Opponent" },
          ]}
        />
        <Text style={[t.type.small, { marginTop: 8 }]}>
          Seam works out which end each player started at from the first serve,
          and follows the change of ends from there.
        </Text>
      </Section>

      <Section title="Format">
        <FormatPicker
          preset={preset}
          onPreset={setPreset}
          noAd={noAd}
          onNoAd={setNoAd}
          finalSet={finalSet}
          onFinalSet={setFinalSet}
        />
      </Section>

      <Section title="Surface">
        <SurfacePicker value={surface} onChange={setSurface} />
      </Section>

      {!session ? (
        <Card tone="alt" style={{ marginBottom: 12, gap: 8 }}>
          <Text style={t.type.bodyStrong}>Sign in to score it</Text>
          <Text style={t.type.small}>
            Seam Vision runs on your Mac, so the video is sent there through
            your account. You can import now and sign in after.
          </Text>
          <Button
            label="Sign in"
            variant="secondary"
            size="sm"
            onPress={() => router.push("/auth")}
          />
        </Card>
      ) : null}

      {error ? (
        <Animated.Text
          entering={fadeIn}
          exiting={fadeOut}
          accessibilityRole="alert"
          style={[t.type.small, { color: t.color.danger, marginBottom: 10 }]}
        >
          {error}
        </Animated.Text>
      ) : null}
      <Button
        testID="import-start"
        label={busy ? "Saving the video…" : "Score this match"}
        size="lg"
        onPress={start}
        disabled={busy || !video}
      />
      <Text style={[t.type.small, { marginTop: 12 }]}>
        The video stays on this {native ? "phone" : "device"} for playback. It’s
        sent to your Mac in pieces, and each piece is deleted from the cloud as
        soon as it arrives.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#000" },
});
