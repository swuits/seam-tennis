import { useShallow } from "zustand/react/shallow";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { openMatch, spokenMatch } from "@/components/match/MatchRow";
import { MatchPoster } from "@/components/poster/MatchPoster";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Controls";
import { Enter } from "@/components/ui/Enter";
import { useLanded } from "@/components/ui/Later";
import { PressableScale } from "@/components/ui/PressableScale";
import { PAGE_GUTTER, PAGE_WIDTH, Screen, Section } from "@/components/ui/Screen";
import { chairNote } from "@/domain/lore";
import { resultOf } from "@/domain/posterArt";
import { headToHead } from "@/domain/stats";
import { Match } from "@/domain/types";
import { selectMatches, useAppStore } from "@/store/useAppStore";
import { useTheme } from "@/theme";
import { arrivals, listItemOut, listLayout } from "@/theme/motion";
import { poster } from "@/theme/tokens";

type Filter = "all" | "won" | "lost" | "video";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
  { value: "video", label: "With video" },
];
const GAP = 16;
/** Each poster is a drawing: hang a wall's worth at a time. */
const PER_WALL = 13;
/** What a phone shows before you scroll; the rest go up when the page has landed. */
const FIRST_SEEN = 3;
/** Rival cards cycle through the poster inks; each pair reads at 4.5:1 or better. */
const RIVAL_INKS = [
  { bg: poster.sun, fg: poster.ink },
  { bg: poster.sky, fg: poster.ink },
  { bg: poster.pink, fg: poster.ink },
  { bg: poster.blue, fg: poster.white },
];

const passes = (m: Match, filter: Filter): boolean =>
  filter === "all" ||
  (filter === "video" ? m.video.length > 0 : resultOf(m) === filter);

export default function Matches() {
  const t = useTheme();
  const matches = useAppStore(useShallow(selectMatches));
  const opponents = useAppStore((s) => s.opponents);
  const myName = useAppStore((s) => s.settings.myName);
  const [filter, setFilter] = useState<Filter>("all");
  const [hung, setHung] = useState(PER_WALL);
  const landed = useLanded();
  const { width } = useWindowDimensions();

  const wall = useMemo(
    () => matches.filter((m) => passes(m, filter)),
    [matches, filter],
  );
  const rivals = useMemo(
    () =>
      Object.values(opponents)
        .map((o) => ({
          o,
          h: headToHead(matches.filter((m) => m.opponentId === o.id)),
        }))
        .filter((x) => x.h.played > 0)
        .sort((a, b) => b.h.played - a.h.played)
        .slice(0, 8),
    [opponents, matches],
  );

  const inner = Math.min(width, PAGE_WIDTH) - PAGE_GUTTER * 2;
  const columns = inner >= 600 ? 3 : 2;
  const small = Math.floor((inner - GAP * (columns - 1)) / columns);
  // The newest match hangs biggest: the full width of a phone, two columns of a larger screen.
  const large = columns === 2 ? inner : small * 2 + GAP;

  const hang = (i: number, size: number) => {
    const m = wall[i];
    return m ? (
      <Enter
        key={m.id}
        arrival={arrivals.poster(i)}
        exiting={listItemOut}
        layout={listLayout}
      >
        <PressableScale
          pressScale={0.97}
          accessibilityRole="button"
          accessibilityLabel={spokenMatch(m)}
          onPress={() => openMatch(m)}
        >
          <MatchPoster match={m} width={size} framed />
        </PressableScale>
      </Enter>
    ) : null;
  };

  return (
    <Screen title={myName ? `${myName}’s wall` : "Your wall"} compactTitle="Matches">
      <View style={styles.actions}>
        <Button
          label="New match"
          variant="ball"
          size="sm"
          onPress={() => router.push("/match/new")}
        />
        <Button
          label="Import a video"
          variant="secondary"
          size="sm"
          hint="Score a match you recorded earlier"
          onPress={() => router.push("/match/import")}
          testID="matches-import"
        />
      </View>

      {matches.length ? (
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Chip
              key={f.value}
              label={f.label}
              selected={filter === f.value}
              onPress={() => {
                setFilter(f.value);
                setHung(PER_WALL);
              }}
            />
          ))}
        </View>
      ) : null}

      {wall.length ? (
        <View style={styles.wall}>
          {hang(0, large)}
          {columns === 3 && wall.length > 1 ? (
            // Two small ones stand as tall as the big one beside them.
            <View style={{ gap: GAP }}>
              {hang(1, small)}
              {hang(2, small)}
            </View>
          ) : null}
          {wall
            .slice(columns === 3 ? 3 : 1, landed ? hung : FIRST_SEEN)
            .map((_, i) => hang(i + (columns === 3 ? 3 : 1), small))}
        </View>
      ) : (
        <View style={[styles.empty, { backgroundColor: t.color.surfaceAlt }]}>
          <Text style={t.type.cardTitle}>
            {matches.length
              ? "No matches match that filter."
              : "Your matches will show up here."}
          </Text>
          {matches.length ? null : (
            <Text style={[t.type.body, { marginTop: 8 }]}>
              Every match you score prints its own poster. While you wait:{" "}
              {chairNote()}
            </Text>
          )}
        </View>
      )}
      {wall.length > hung ? (
        <Button
          label={`Show ${Math.min(PER_WALL, wall.length - hung)} more`}
          variant="secondary"
          style={{ marginTop: 20 }}
          onPress={() => setHung((n) => n + PER_WALL)}
        />
      ) : null}

      {rivals.length ? (
        <Section title="Rivals">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -PAGE_GUTTER }}
            contentContainerStyle={styles.rivals}
          >
            {rivals.map(({ o, h }, i) => {
              const ink = t.isHighContrast
                ? { bg: t.color.bg, fg: t.color.text }
                : RIVAL_INKS[i % RIVAL_INKS.length];
              return (
                <PressableScale
                  key={o.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.name}: ${h.wins} wins, ${h.losses} losses. Open head to head.`}
                  onPress={() => router.push(`/opponent/${o.id}`)}
                  style={[
                    styles.rival,
                    {
                      backgroundColor: ink.bg,
                      borderColor: t.color.outline,
                      borderWidth: t.isHighContrast ? 1.5 : 0,
                    },
                  ]}
                >
                  <Text
                    style={{ ...t.fonts.bodyBold, fontSize: 17, color: ink.fg }}
                    numberOfLines={1}
                  >
                    {o.name}
                  </Text>
                  <Text
                    style={{ ...t.fonts.display, fontSize: 44, color: ink.fg }}
                  >
                    {h.wins}–{h.losses}
                  </Text>
                </PressableScale>
              );
            })}
          </ScrollView>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 14 },
  filters: { flexDirection: "row", flexWrap: "wrap", marginTop: 22 },
  wall: { flexDirection: "row", flexWrap: "wrap", gap: GAP, marginTop: 10 },
  empty: { padding: 20, borderRadius: 6, marginTop: 24 },
  rivals: { gap: 10, paddingHorizontal: PAGE_GUTTER },
  rival: {
    borderRadius: 6,
    padding: 16,
    width: 148,
    height: 148,
    justifyContent: "space-between",
  },
});
