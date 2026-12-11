// The operator's Access session: who is signed in, since when and until when actions are allowed,
// with signing in again in a popup (./sign-in.ts). The sidebar's account links here.
import { AdminWhoAmI } from "@portifact/contracts/admin";
import { Badge, Button, Callout, DetailList, PageHeader, Panel } from "@portifact/ui";
import { CircleCheck, Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getJson } from "./api.ts";
import { date as dateTime } from "./format.ts";
import { Loader, useLoad } from "./parts.tsx";
import { ACCESS_LOGOUT, announceSignedIn, type SignInOutcome, signInAgain } from "./sign-in.ts";

/** Re-renders every `ms`, so a deadline on screen turns past by itself. */
function useNow(ms: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const NOTES: Partial<Record<SignInOutcome, string>> = {
  cancelled: "Signing in was cancelled.",
  timeout: "The sign-in did not finish in five minutes.",
  still_old:
    "Access gave back the earlier sign-in. Sign out of Access entirely, then sign in again.",
};

export function SessionScreen() {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`me:${version}`, () => getJson("/api/me", AdminWhoAmI));
  const now = useNow(30_000);
  const [waiting, setWaiting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const signIn = async () => {
    controller.current = new AbortController();
    setWaiting(true);
    setNote(null);
    const outcome = await signInAgain("session", controller.current.signal);
    controller.current = null;
    if (outcome === "reloading") return;
    setWaiting(false);
    setNote(NOTES[outcome] ?? null);
    setVersion((v) => v + 1);
  };
  return (
    <>
      <PageHeader
        title="Your session"
        description="You can view records throughout your Cloudflare Access session. To make changes, sign in again if more than an hour has passed."
      />
      <Loader loaded={loaded} label="your session">
        {(me) => {
          const canAct = me.canActUntil > now;
          return (
            <div className="flex flex-col gap-6">
              <Panel
                title="Access"
                actions={
                  canAct ? (
                    <Badge emphasis="strong" icon={<CircleCheck className="size-3.5" />}>
                      Can act
                    </Badge>
                  ) : (
                    <Badge icon={<Eye className="size-3.5" />}>Reading only</Badge>
                  )
                }
              >
                <DetailList
                  framed={false}
                  items={[
                    { term: "Email", detail: me.email },
                    { term: "Signed in", detail: dateTime(me.signedInAt) },
                    {
                      term: canAct ? "Actions allowed until" : "Actions allowed until (passed)",
                      detail: dateTime(me.canActUntil),
                    },
                  ]}
                />
              </Panel>
              {note ? (
                <Callout tone="error" title="Not signed in again">
                  {note}
                </Callout>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {waiting ? (
                  <Button intent="secondary" onClick={() => controller.current?.abort()}>
                    Cancel signing in
                  </Button>
                ) : (
                  <Button intent={canAct ? "secondary" : "primary"} onClick={() => void signIn()}>
                    Sign in again
                  </Button>
                )}
                <a className="inline-flex items-center px-2 text-sm" href={ACCESS_LOGOUT}>
                  Sign out of Cloudflare Access
                </a>
              </div>
              {waiting ? (
                <p className="text-sm text-text-muted" role="status">
                  Waiting for the sign-in window to finish.
                </p>
              ) : null}
            </div>
          );
        }}
      </Loader>
    </>
  );
}

/** The popup's page after Access signed the operator in: it tells the panel and closes. */
export function SignedInScreen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!announceSignedIn()) setOpen(true);
  }, []);
  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-8">
      <h1 className="text-xl font-semibold">Signed in</h1>
      <p className="text-sm text-text-muted">
        {open
          ? "You are signed in again. Close this window to go back to the panel, which carries on by itself."
          : "Going back to the panel."}
      </p>
    </main>
  );
}
