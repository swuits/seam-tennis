import { useShallow } from "zustand/react/shallow";
import { Redirect } from "expo-router";
import { HomeCourt } from "@/components/court/HomeCourt";
import { useCourtSurface } from "@/components/court/useCourtSurface";
import { needsWelcome } from "@/domain/onboarding";
import { selectMatches, useAppStore } from "@/store/useAppStore";
import { CourtTheme } from "@/theme";

/** Someone new gets the welcome first. Links into other screens still open directly. */
export default function HomeTab() {
  const fresh = useAppStore(needsWelcome);
  return fresh ? <Redirect href="/welcome" /> : <Home />;
}

function Home() {
  const surface = useCourtSurface();
  const matches = useAppStore(useShallow(selectMatches));
  return (
    <CourtTheme surface={surface}>
      <HomeCourt surface={surface} matches={matches} />
    </CourtTheme>
  );
}
