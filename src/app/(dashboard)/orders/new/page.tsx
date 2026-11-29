import View from "./page-view";

export default function Page() {
  return <View />;
}

// Personal, permission-scoped page: it always waits for the signed-in user on the server, so Next.js dev
// should not warn about it being "instant" (the insight badge). The page itself is the browser-side view next to this file.
export const instant = false;
