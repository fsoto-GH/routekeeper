import { useEffect, useState } from "react";
import type { Comparison, Copy } from "./api/types";
import { ChangesScreen } from "./changes/ChangesScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { Guide } from "./guide/Guide";
import { useGuide } from "./guide/useGuide";
import { addressOf, copyInAddress, type CopyRef } from "./lib/copyAddress";
import { addRecentRoute } from "./lib/recentRoutes";
import { loadUnits, saveUnits, type Units } from "./lib/units";
import { ResultsScreen } from "./results/ResultsScreen";
import { takeArrival } from "./start/arrival";
import { SignedIn } from "./start/SignedIn";
import { StartScreen } from "./start/StartScreen";

/** A comparison is kept in memory only, so reloading loses it. The changes in a copy have their own address. */
export default function App() {
  const [units, setUnits] = useState<Units>(loadUnits);
  const [arrival] = useState(takeArrival);
  const [routeText, setRouteText] = useState(arrival.routeText);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [copyRef, setCopyRef] = useState<CopyRef | null>(() => copyInAddress());
  const guide = useGuide();
  const [made, setMade] = useState<Copy | null>(null);

  useEffect(() => {
    const follow = () => {
      const next = copyInAddress();
      // Opening the guide changes the address too, but not the copy.
      setCopyRef((now) => (now?.id === next?.id && now?.original === next?.original ? now : next));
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
    setComparison(c);
  };

  const goTo = (ref: CopyRef | null) => {
    window.history.pushState(null, "", ref ? addressOf(ref) : "/");
    setCopyRef(ref);
  };
  const showCopy = (copy: Copy) => {
    setMade(copy);
    goTo({ id: copy.id, original: null });
  };
  const restart = () => {
    if (copyRef) goTo(null);
    setComparison(null);
  };

  if (arrival.signInDone) return <SignedIn />;

  return (
    <div className="rk-app">
      <Header units={units} onUnits={changeUnits} onGuide={() => guide.go(null)} onRestart={comparison || copyRef ? restart : undefined} />
      {copyRef && (
        <ErrorBoundary key={copyRef.id}>
          <ChangesScreen
            copyRef={copyRef}
            made={made?.id === copyRef.id ? made : null}
            units={units}
            onOriginal={(original) => goTo({ id: copyRef.id, original })}
            onBack={comparison ? () => goTo(null) : undefined}
          />
        </ErrorBoundary>
      )}
      {comparison && (
        // Out of sight, not gone: its decisions are still there on the way back.
        <div className="rk-screen" hidden={copyRef !== null}>
          <ErrorBoundary>
            <ResultsScreen comparison={comparison} units={units} onRestart={restart} onShowCopy={showCopy} />
          </ErrorBoundary>
        </div>
      )}
      {!comparison && !copyRef && (
        <ErrorBoundary>
          <StartScreen
            units={units}
            routeText={routeText}
            onRouteText={setRouteText}
            signInFailed={arrival.signInFailed}
            onCompared={show}
            onOpenCopy={(id) => goTo({ id, original: null })}
          />
        </ErrorBoundary>
      )}
      {guide.open && (
        // A mistake in the guide only closes it.
        <ErrorBoundary fallback={null} onError={guide.close}>
          <Guide section={guide.section} onGo={guide.go} onClose={guide.close} />
        </ErrorBoundary>
      )}
    </div>
  );
}
