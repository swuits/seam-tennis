import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { PointContext } from "@/domain/scoring";
import { Match, Point } from "@/domain/types";
import { formatClock } from "@/domain/video";
import Animated from "react-native-reanimated";
import { useTheme } from "@/theme";
import { fadeIn, fadeOut, listItemOut, listLayout } from "@/theme/motion";

const OUTCOME_LABEL: Record<string, string> = {
  ace: "Ace",
  serviceWinner: "Service winner",
  doubleFault: "Double fault",
  winner: "Winner",
  unforcedError: "Unforced error",
  forcedError: "Forced error",
};

interface Props {
  match: Match;
  contexts: PointContext[];
  onFlip: (p: Point) => void;
  onDelete: (p: Point) => void;
  onJump?: (p: Point) => void;
}

/** Every point, editable. Fixing a wrong call is one tap — the score is recomputed from the list. */
export function PointList({
  match,
  contexts,
  onFlip,
  onDelete,
  onJump,
}: Props) {
  const t = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const names = { me: match.myName, opp: match.opponentName };

  return (
    <View>
      {match.points.map((p, i) => {
        const ctx = contexts[i];
        const tags = [
          p.auto && p.auto.confidence < 0.6
            ? "Check this"
            : p.auto
              ? "Scored by Seam"
              : null,
          ctx?.matchPointFor
            ? "Match point"
            : ctx?.setPointFor
              ? "Set point"
              : ctx?.isBreakPoint
                ? "Break point"
                : null,
          p.outcome ? OUTCOME_LABEL[p.outcome] : null,
          p.rallyLength ? `${p.rallyLength} shots` : null,
        ].filter(Boolean);
        const expanded = open === p.id;
        const label = `Point ${i + 1}, ${names[p.winner]} won${ctx ? `, score before ${ctx.scoreBefore}` : ""}${tags.length ? `, ${tags.join(", ")}` : ""}`;
        return (
          <Animated.View
            key={p.id}
            // In a browser each row would also play this when the whole page goes, one by one: with 200
            // points that froze the app for over a second.
            exiting={Platform.OS === "web" ? undefined : listItemOut}
            layout={listLayout}
            style={[styles.row, { borderBottomColor: t.color.border }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint="Opens edit options"
              accessibilityState={{ expanded }}
              onPress={() => setOpen(expanded ? null : p.id)}
              style={[styles.main, { minHeight: t.minTouch }]}
            >
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor:
                      p.winner === "me" ? t.color.me : t.color.opp,
                  },
                ]}
              />
              <Text
                style={[t.type.small, styles.score, { color: t.color.text }]}
              >
                {ctx?.scoreBefore ?? ""}
              </Text>
              <Text style={[t.type.small, { flex: 1 }]} numberOfLines={1}>
                {names[p.winner]}
                {tags.length ? ` · ${tags.join(" · ")}` : ""}
              </Text>
              {p.startT !== undefined ? (
                <Text style={t.type.small}>{formatClock(p.startT)}</Text>
              ) : null}
            </Pressable>
            {expanded ? (
              <Animated.View
                entering={fadeIn}
                exiting={fadeOut}
                style={styles.actions}
              >
                {onJump && p.startT !== undefined ? (
                  <Action label="Watch" onPress={() => onJump(p)} />
                ) : null}
                <Action
                  label={`Give to ${p.winner === "me" ? names.opp : names.me}`}
                  onPress={() => onFlip(p)}
                />
                <Action label="Delete" danger onPress={() => onDelete(p)} />
              </Animated.View>
            ) : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

function Action({
  label,
  onPress,
  danger,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.action,
        {
          minHeight: t.minTouch - 8,
          borderColor: danger ? t.color.danger : t.color.border,
        },
      ]}
    >
      <Text
        style={{
          ...t.fonts.bodyBold,
          color: danger ? t.color.danger : t.color.text,
          fontSize: 14,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  score: { width: 96, fontVariant: ["tabular-nums"] },
  actions: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 10,
    flexWrap: "wrap",
  },
  action: {
    borderWidth: 1.5,
    borderRadius: 6,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
});
