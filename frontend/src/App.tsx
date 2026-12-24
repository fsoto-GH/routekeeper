import { useEffect, useState } from "react";
import type { Comparison, Copy } from "./api/types";
import { ChangesScreen } from "./changes/ChangesScreen";
import { Header } from "./components/Header";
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
  const [made, setMade] = useState<Copy | null>(null);

  useEffect(() => {
    const follow = () => setCopyRef(copyInAddress());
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
      <Header units={units} onUnits={changeUnits} onRestart={comparison || copyRef ? restart : undefined} />
      {copyRef && (
        <ChangesScreen
          key={copyRef.id}
          copyRef={copyRef}
          made={made?.id === copyRef.id ? made : null}
          units={units}
          onOriginal={(original) => goTo({ id: copyRef.id, original })}
          onBack={comparison ? () => goTo(null) : undefined}
        />
      )}
      {comparison && (
        // Out of sight, not gone: its decisions are still there on the way back.
        <div className="rk-screen" hidden={copyRef !== null}>
          <ResultsScreen comparison={comparison} units={units} onRestart={restart} onShowCopy={showCopy} />
        </div>
      )}
      {!comparison && !copyRef && (
        <StartScreen
          units={units}
          routeText={routeText}
          onRouteText={setRouteText}
          signInFailed={arrival.signInFailed}
          onCompared={show}
          onOpenCopy={(id) => goTo({ id, original: null })}
        />
      )}
    </div>
  );
}
