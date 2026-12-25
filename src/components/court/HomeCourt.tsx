/**
 * Home is a court. Each part of it is a place to go: your last match at the far end, a game
 * of keep-ups and your record in the far service boxes, practice and videos in the near ones, and the ball
 * waiting on your baseline to start a match. The tramlines fill up with the week's goals.
 */
import { router, useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ReactNode, useEffect, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LaunchTarget } from "@/components/brand/Launch";
import { SeamMark } from "@/components/brand/SeamMark";
import { openMatch, spokenMatch } from "@/components/match/MatchRow";
import { MatchPoster } from "@/components/poster/MatchPoster";
import { PulseDot, Rise } from "@/components/ui/Motion";
import { PressableScale } from "@/components/ui/PressableScale";
import { Box, courtPlan } from "@/domain/courtPlan";
import { keepUpsLayout } from "@/domain/keepUps";
import { fitSize } from "@/domain/letters";
import { greeting, SURFACES } from "@/domain/lore";
import { resultOf, setLine } from "@/domain/posterArt";
import { playStreak, weeklyProgress, winLossRecord } from "@/domain/practice";
import { Match } from "@/domain/types";
import { dayName } from "@/domain/when";
import { launchDelay } from "@/lib/launchClock";
import { selectMatches, selectSessions, useAppStore } from "@/store/useAppStore";
import { useTheme } from "@/theme";
import { springs } from "@/theme/motion";
import { courtPaint, CourtSurface } from "@/theme/tokens";
import { useShallow } from "zustand/react/shallow";
import { CourtBackdrop, Net } from "./CourtBackdrop";
import { KeepUps, NOTE_LINE } from "./KeepUps";

/** From here on there is room to hang posters beside the court. */
const WIDE = 960;
const COURT_MAX = 520;
/** A shorter court than this can't hold its text: the screen scrolls instead. */
const COURT_MIN = 456;
const HEAD = 104;
const HEAD_SHORT = 80;
/** Below this height the heading gives some of its room to the court. */
const SHORT = 720;
/** Room for the tab bar under the near baseline. */
const FOOT = 92;
const BALL = 84;

export function HomeCourt({
  surface,
  matches,
}: {
  surface: CourtSurface;
  matches: Match[];
}) {
  const t = useTheme();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { width: screen, height: tall } = useWindowDimensions();
  const wide = screen >= WIDE;
  const width = wide ? Math.round(Math.min(screen * 0.5, 620)) : screen;
  const head = tall < SHORT ? HEAD_SHORT : HEAD;
  const top = insets.top + head;
  const bottom = Math.max(insets.bottom, 10) + FOOT;
  const height = Math.max(tall, top + bottom + COURT_MIN);
  const side = Math.max(width * 0.075, (width - COURT_MAX) / 2);
  const plan = useMemo(
    () => courtPlan(width, height, { top, bottom, side }),
    [width, height, top, bottom, side],
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.color.bg }}>
      {focused ? <StatusBar style="light" /> : null}
      <ScrollView
        testID="home-court"
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ width: screen, height }}
      >
        <View style={{ width, height }}>
          <CourtBackdrop plan={plan} surface={surface} net={false} />
          <Header plan={plan} top={insets.top} height={head} surface={surface} />
          <Boxes plan={plan} matches={matches} />
          <Net plan={plan} color={courtPaint(surface, t.mode).line} />
        </View>
        {wide ? (
          <Wall
            matches={matches}
            left={width}
            width={screen - width}
            height={height}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

type Plan = ReturnType<typeof courtPlan>;

function Header({
  plan,
  top,
  height,
  surface,
}: {
  plan: Plan;
  top: number;
  height: number;
  surface: CourtSurface;
}) {
  const t = useTheme();
  const name = useAppStore((s) => s.settings.myName);
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const streak = playStreak(matches, sessions);
  const title = name ? `${name}’s court` : "Center court";
  const room = plan.court.width - 3 * SWATCH - 8;
  return (
    <View
      style={[
        styles.head,
        { top, left: plan.court.x, width: plan.court.width, height },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
          style={[
            t.type.title,
            {
              fontSize: Math.max(17, fitSize(title, "SeamPoster", room, 28, -0.03)),
              lineHeight: 36,
              letterSpacing: -0.6,
            },
          ]}
        >
          {title}
        </Text>
        <Text style={[t.type.body, { fontSize: 16 }]}>
          {streak > 1 ? `${streak} days in a row` : greeting()}
        </Text>
      </View>
      <SurfacePicker surface={surface} />
    </View>
  );
}

const SWATCH = 44;
const PICKABLE: CourtSurface[] = ["hard", "clay", "grass"];

/** Repaints the app. Your next match starts on this surface too. */
function SurfacePicker({ surface }: { surface: CourtSurface }) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Court surface"
      style={styles.swatches}
    >
      {PICKABLE.map((s) => {
        const on = s === surface;
        return (
          <PressableScale
            key={s}
            pressScale={0.88}
            testID={`court-${s}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={`${SURFACES[s].label} court`}
            onPress={() => useAppStore.getState().setSettings({ court: s })}
            style={styles.swatchTarget}
          >
            <View
              style={[
                styles.swatch,
                {
                  backgroundColor: courtPaint(s, "light").in,
                  borderColor: "#FFFFFF",
                  borderWidth: on ? 4 : 1.5,
                  transform: [{ scale: on ? 1.12 : 0.9 }],
                },
              ]}
            >
              {t.isHighContrast ? (
                <Text
                  style={{ ...t.fonts.bodyBold, fontSize: 12, color: "#FFFFFF" }}
                >
                  {SURFACES[s].label[0]}
                </Text>
              ) : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

/** A part of the court you can press. It lights up under your finger. */
function Zone({
  box,
  label,
  onPress,
  children,
  index,
  testID,
  centred,
  lift = 0,
  still,
}: {
  box: Box;
  label: string;
  onPress: () => void;
  children: ReactNode;
  index: number;
  testID?: string;
  centred?: boolean;
  /** Moves the content up by this much. */
  lift?: number;
  /** Holds its place from the first frame: the opening's ball is flying to it. */
  still?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const { x: left, y: top, width, height } = box;
  const inside = [styles.zone, centred ? styles.zoneCentred : null, { paddingBottom: 2 * lift }];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        {
          position: "absolute",
          left,
          top,
          width,
          height,
          backgroundColor: pressed
            ? "rgba(255,255,255,0.2)"
            : hovered
              ? "rgba(255,255,255,0.08)"
              : "transparent",
          borderColor: "#FFFFFF",
          borderWidth: focused && Platform.OS === "web" ? 6 : 0,
        },
      ]}
    >
      {still ? (
        <View style={inside}>{children}</View>
      ) : (
        <Rise index={index} style={inside}>
          {children}
        </Rise>
      )}
    </Pressable>
  );
}

function Boxes({ plan, matches }: { plan: Plan; matches: Match[] }) {
  const t = useTheme();
  const sessions = useAppStore(useShallow(selectSessions));
  const goals = useAppStore((s) => s.goals);
  const progress = useMemo(
    () => weeklyProgress(goals, matches, sessions),
    [goals, matches, sessions],
  );
  const record = useMemo(() => winLossRecord(matches), [matches]);
  const live = matches.find((m) => m.status === "live" && m.points.length > 0);
  const last = live ?? matches.find((m) => m.points.length > 0);

  const { court, left, right, centre, net, farService, nearService } = plan;
  const half = centre - left;
  const base = court.y + court.height;
  const wins = `${record.wins}–${record.losses}`;
  const number = Math.min(56, half * 0.38);
  // Won–lost keeps level with the game beside it.
  const { lift } = keepUpsLayout({ width: half, height: net - farService }, Math.round(number * 1.14) + NOTE_LINE);
  const small = { ...t.fonts.bodyBold, fontSize: 16, lineHeight: 20, color: t.color.text };
  const linkSize = Math.floor(fitSize("Practice", "SeamScore", half - 26, 32));
  const link = {
    ...t.fonts.display,
    fontSize: linkSize,
    lineHeight: Math.round(linkSize * 1.13),
    color: t.color.text,
  };
  const serve = progress.firstServePct;
  const ball = Math.round(Math.min(BALL, (base - nearService) * 0.7, (right - left) * 0.3));
  const startSize = Math.floor(
    fitSize("a match", "SeamScore", right - left - ball - 48, Math.min(46, ball * 0.56)),
  );
  return (
    <>
      <Alley
        box={{ x: court.x, y: court.y, width: left - court.x, height: court.height }}
        pct={progress.minutesPct}
        text={`${progress.minutes} of ${goals.weeklyMinutes} min this week`}
      />
      <Alley
        box={{ x: right, y: court.y, width: court.x + court.width - right, height: court.height }}
        pct={serve === null ? 0 : serve / Math.max(0.01, goals.firstServePct)}
        text={
          serve === null
            ? "First serves: none tagged yet"
            : `${Math.round(serve * 100)}% of ${Math.round(goals.firstServePct * 100)}% first serves in`
        }
      />

      <Zone
        index={1}
        centred
        box={{ x: left, y: court.y, width: right - left, height: farService - court.y }}
        label={
          live
            ? `Match in progress against ${live.opponentName}. Resume.`
            : last
              ? spokenMatch(last)
              : "Import a match you recorded"
        }
        onPress={() => (last ? openMatch(last) : router.push("/match/import"))}
      >
        <LastMatch match={last} live={Boolean(live)} width={right - left - 24} height={farService - court.y} />
      </Zone>

      <KeepUps
        index={2}
        size={number}
        box={{ x: left, y: farService, width: half, height: net - farService }}
      />
      <Zone
        index={3}
        lift={lift}
        box={{ x: centre, y: farService, width: half, height: net - farService }}
        label={`${record.wins} wins, ${record.losses} losses. Open your matches.`}
        onPress={() => router.push("/matches")}
      >
        <Text
          style={[t.type.numeral, { fontSize: number, lineHeight: Math.round(number * 1.14) }]}
        >
          {wins}
        </Text>
        <Text style={small}>Won–lost</Text>
      </Zone>

      <Zone
        index={4}
        box={{ x: left, y: net, width: half, height: nearService - net }}
        label="Practice drills"
        onPress={() => router.push("/practice")}
      >
        <Text style={link}>{"Practice\ndrills"}</Text>
      </Zone>
      <Zone
        index={5}
        box={{ x: centre, y: net, width: half, height: nearService - net }}
        label="Import a recording"
        onPress={() => router.push("/match/import")}
      >
        <Text style={link}>{"Score a\nvideo"}</Text>
      </Zone>

      <Zone
        index={6}
        centred
        still
        testID="start-match"
        box={{ x: left, y: nearService, width: right - left, height: base - nearService }}
        label="Start a match"
        onPress={() => router.push("/match/new")}
      >
        <View style={styles.start}>
          <LaunchTarget size={ball}>
            {(landed) => (landed ? <SeamMark size={ball} decorative /> : null)}
          </LaunchTarget>
          <Text
            style={{
              ...t.fonts.display,
              fontSize: startSize,
              lineHeight: startSize,
              color: t.color.text,
            }}
          >
            {"Start\na match"}
          </Text>
        </View>
      </Zone>
    </>
  );
}

function LastMatch({
  match,
  live,
  width,
  height,
}: {
  match?: Match;
  live: boolean;
  width: number;
  height: number;
}) {
  const t = useTheme();
  const small = { ...t.fonts.bodyBold, fontSize: 17, lineHeight: 22, color: t.color.text };
  if (!match)
    return (
      <>
        <Text style={[t.type.cardTitle, styles.centredText]}>
          {"Your first match\ngoes here"}
        </Text>
        <Text style={[t.type.body, styles.centredText, { fontSize: 16 }]}>
          Play one, or bring in a video.
        </Text>
      </>
    );
  const score = setLine(match);
  const size = fitSize(score, "SeamScore", width, Math.min(54, (height - 22 * (live ? 2 : 1) - 14) / 1.12));
  const verb = { won: "Beat", lost: "Lost to", unfinished: "Unfinished v", live: "Playing" }[resultOf(match)];
  return (
    <>
      <View style={styles.liveRow}>
        {live ? <PulseDot color={t.color.recording} active /> : null}
        <Text numberOfLines={1} style={[small, { flexShrink: 1 }]}>
          {live
            ? `On court now v ${match.opponentName}`
            : `${verb} ${match.opponentName} ${dayName(match.createdAt)}`}
        </Text>
      </View>
      <Text
        maxFontSizeMultiplier={1.1}
        style={[t.type.numeral, { fontSize: size, lineHeight: Math.round(size * 1.12) }]}
      >
        {score}
      </Text>
      {live ? <Text style={small}>Back to the match</Text> : null}
    </>
  );
}

/** A tramline that fills from your end towards the goal. */
function Alley({ box, pct, text }: { box: Box; pct: number; text: string }) {
  const t = useTheme();
  const full = Math.max(0, Math.min(1, pct));
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(
      withDelay(
        launchDelay() + 500,
        withSpring(full, { ...springs.settle, reduceMotion: ReduceMotion.System }),
      ),
    );
  }, [p, full]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleY: p.value }] }));
  const inset = 2;
  const length = box.height / 2 - 40;
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={text}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(full * 100) }}
      style={[
        styles.alley,
        {
          left: box.x + inset,
          top: box.y + inset,
          width: box.width - inset * 2,
          height: box.height - inset * 2,
        },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            transformOrigin: "bottom",
            backgroundColor: t.isHighContrast ? "#4A4A4A" : t.color.ink,
          },
          fill,
        ]}
      />
      <View
        aria-hidden
        style={{
          position: "absolute",
          width: length,
          height: 20,
          left: box.width / 2 - inset - length / 2,
          // Turned about its middle, so it starts level with your baseline and reads upwards.
          bottom: 14 + length / 2 - 10,
          transform: [{ rotate: "-90deg" }],
        }}
      >
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.15}
          style={{ ...t.fonts.bodyBold, fontSize: 15, lineHeight: 20, color: t.color.text }}
        >
          {text}
        </Text>
      </View>
    </View>
  );
}

/** Beside the court on a big screen: your latest posters. */
function Wall({
  matches,
  left,
  width,
  height,
}: {
  matches: Match[];
  left: number;
  width: number;
  height: number;
}) {
  const t = useTheme();
  const recent = matches.filter((m) => m.points.length > 0).slice(0, 4);
  const gap = 24;
  const each = Math.min((width - gap * 3) / 2, ((height - gap * 3 - 90) / 2) * 0.7);
  return (
    <View style={[styles.wall, { left, width, height, gap, padding: gap, backgroundColor: t.color.ink }]}>
      {recent.length ? (
        recent.map((m, i) => (
          <Rise key={m.id} index={2 + i}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={spokenMatch(m)}
              onPress={() => openMatch(m)}
            >
              <MatchPoster match={m} width={each} />
            </PressableScale>
          </Rise>
        ))
      ) : (
        <Text style={[t.type.cardTitle, styles.centredText, { maxWidth: 320 }]}>
          Every match you score prints its own poster. They’ll hang here.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { position: "absolute", flexDirection: "row", alignItems: "center", gap: 8 },
  swatches: { flexDirection: "row", marginRight: -6 },
  swatchTarget: { width: SWATCH, height: SWATCH, alignItems: "center", justifyContent: "center" },
  swatch: { width: 28, height: 28, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  zone: { flex: 1, justifyContent: "center", paddingHorizontal: 14 },
  zoneCentred: { alignItems: "center", paddingHorizontal: 12 },
  centredText: { textAlign: "center" },
  liveRow: { flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%" },
  start: { flexDirection: "row", alignItems: "center", gap: 16 },
  alley: { position: "absolute", overflow: "hidden" },
  wall: {
    position: "absolute",
    top: 0,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    justifyContent: "center",
    alignItems: "center",
  },
});
