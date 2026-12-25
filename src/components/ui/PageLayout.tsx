/** Goes around every page (`screenLayout` in the navigators). */
import { usePathname } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { ReactElement, useLayoutEffect, useRef } from "react";
import { pageShown } from "@/lib/pageMotion";

/** Says when the page is in place: its address changes a moment before it does. */
function Page({ children }: { children: ReactElement }) {
  const path = usePathname();
  const focused = useIsFocused();
  const latest = useRef(path);
  useLayoutEffect(() => {
    latest.current = path;
  });
  useLayoutEffect(() => {
    if (focused) pageShown(latest.current);
  }, [focused]);
  return children;
}

export const pageLayout = ({ children }: { children: ReactElement }) => <Page>{children}</Page>;
