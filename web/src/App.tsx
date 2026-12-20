import { useEffect, useState } from "react";
import { Shell } from "./Shell";
import AgentKeys from "./screens/AgentKeys";
import Businesses from "./screens/Businesses";
import RegisterPasskey from "./screens/RegisterPasskey";
import SignIn from "./screens/SignIn";

export function navigate(to: string): void {
  if (window.location.pathname === to) {
    return;
  }
  window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function matchPasskeyToken(pathname: string): string | null {
  const match = /^\/passkey\/([^/]+)\/?$/.exec(pathname);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  if (pathname === "/sign-in") {
    return <SignIn />;
  }

  const passkeyToken = matchPasskeyToken(pathname);
  if (passkeyToken !== null) {
    return <RegisterPasskey token={passkeyToken} />;
  }

  if (pathname === "/keys") {
    return (
      <Shell active="keys">
        <AgentKeys />
      </Shell>
    );
  }

  return (
    <Shell active="businesses">
      <Businesses />
    </Shell>
  );
}
