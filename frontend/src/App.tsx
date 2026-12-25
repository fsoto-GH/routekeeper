import { useEffect, useState } from "react";
import type { Comparison, Copy } from "./api/types";
import { ChangesScreen } from "./changes/ChangesScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { Guide } from "./guide/Guide";
import { guideIn, useGuide } from "./guide/useGuide";
import { addressOf, copyInAddress, type CopyRef } from "./lib/copyAddress";
import { addRecentRoute } from "./lib/recentRoutes";
import { loadUnits, saveUnits, type Units } from "./lib/units";
import { ResultsScreen } from "./results/ResultsScreen";
import { takeArrival } from "./start/arrival";
import { SignedIn } from "./start/SignedIn";
import { StartScreen } from "./start/StartScreen";

/** Marks the step in the browser's history where the comparison was on screen. */
const RESULTS = "results";
const onResults = () => Boolean((window.history.state as Record<string, unknown> | null)?.[RESULTS]);

/**
 * A comparison is kept in memory only, so reloading loses it. It stays until there is another one, because
 * one tap on "New comparison" or Back must not throw the decisions away. The changes in a copy have their own address.
 */
export default function App() {
  const [units, setUnits] = useState<Units>(loadUnits);
  const [arrival] = useState(takeArrival);
  const [routeText, setRouteText] = useState(arrival.routeText);
  const [comparison, setComparison] = useState<{ of: Comparison; round: number } | null>(null);
  const [showing, setShowing] = useState(false);
  const [copyRef, setCopyRef] = useState<CopyRef | null>(() => copyInAddress());
  const guide = useGuide();
  const [made, setMade] = useState<Copy | null>(null);

  useEffect(() => {
    const follow = () => {
      const next = copyInAddress();
      // Opening the guide changes the address too, but not the copy.
      setCopyRef((now) => (now?.id === next?.id && now?.original === next?.original ? now : next));
      if (!guideIn(window.location.hash).open) setShowing(onResults());
    };
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  const changeUnits = (next: Units) => {
    setUnits(next);
    saveUnits(next);
  };

  const show = (c: Comparison) => {
    addRecentRoute(c.route);
    setComparison((now) => ({ of: c, round: (now?.round ?? 0) + 1 }));
    goBack();
  };

  const goTo = (ref: CopyRef | null, results = false) => {
    window.history.pushState(results ? { [RESULTS]: true } : null, "", ref ? addressOf(ref) : "/");
    setCopyRef(ref);
    setShowing(results);
  };
  const goBack = () => goTo(null, true);
  const showCopy = (copy: Copy) => {
    setMade(copy);
    goTo({ id: copy.id, original: null });
  };
  const restart = () => goTo(null);
  const atResults = comparison !== null && showing && copyRef === null;

  if (arrival.signInDone) return <SignedIn />;

  return (
    <div className="rk-app">
      <Header units={units} onUnits={changeUnits} onGuide={() => guide.go(null)} onRestart={atResults || copyRef ? restart : undefined} />
      {copyRef && (
        <ErrorBoundary key={copyRef.id}>
          <ChangesScreen
            copyRef={copyRef}
            made={made?.id === copyRef.id ? made : null}
            units={units}
            onOriginal={(original) => goTo({ id: copyRef.id, original })}
            onBack={comparison ? goBack : undefined}
          />
        </ErrorBoundary>
      )}
      {comparison && (
        // Out of sight, not gone: its decisions are still there on the way back.
        <div key={comparison.round} className="rk-screen" hidden={!atResults}>
          <ErrorBoundary>
            <ResultsScreen comparison={comparison.of} units={units} visible={atResults} onRestart={restart} onShowCopy={showCopy} />
          </ErrorBoundary>
        </div>
      )}
      {!atResults && !copyRef && (
        <ErrorBoundary>
          <StartScreen
            units={units}
            routeText={routeText}
            onRouteText={setRouteText}
            signInFailed={arrival.signInFailed}
            onCompared={show}
            open={comparison?.of.route.name ?? null}
            onBack={goBack}
            onOpenCopy={(id) => goTo({ id, original: null })}
          />
        </ErrorBoundary>
      )}
      {guide.open && (
        // A mistake in the guide only closes it.
        <ErrorBoundary fallback={null} onError={() => guide.close()}>
          <Guide section={guide.section} onGo={guide.go} onClose={guide.close} />
        </ErrorBoundary>
      )}
    </div>
  );
}
