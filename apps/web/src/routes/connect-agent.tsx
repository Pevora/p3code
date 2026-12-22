import { createFileRoute, useLocation, useRouter } from "@tanstack/react-router";

import { ConnectAgentSurface } from "../components/auth/ConnectAgentSurface";

export const Route = createFileRoute("/connect-agent")({
  component: ConnectAgentRoute,
});

function ConnectAgentRoute() {
  const router = useRouter();
  const linkUrl = useLocation({
    select: ({ search }) =>
      "url" in search && typeof search.url === "string" ? search.url : undefined,
  });
  return (
    <ConnectAgentSurface
      key={linkUrl}
      linkUrl={linkUrl}
      onClose={window.desktopBridge ? () => router.history.replace("/") : undefined}
    />
  );
}
