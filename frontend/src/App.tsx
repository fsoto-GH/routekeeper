import { useState } from "react";
import type { Comparison } from "./api/types";
import { Header } from "./components/Header";
import { loadUnits, saveUnits, type Units } from "./lib/units";
import { ResultsScreen } from "./results/ResultsScreen";
import { takeArrival } from "./start/arrival";
import { StartScreen } from "./start/StartScreen";

/** Two screens, kept in memory only: reloading returns to the start. */
export default function App() {
  const [units, setUnits] = useState<Units>(loadUnits);
  const [arrival] = useState(takeArrival);
  const [routeText, setRouteText] = useState(arrival.routeText);
  const [comparison, setComparison] = useState<Comparison | null>(null);

  const changeUnits = (next: Units) => {
    setUnits(next);
    saveUnits(next);
  };

  return (
    <div className="rk-app">
      <Header units={units} onUnits={changeUnits} onRestart={comparison ? () => setComparison(null) : undefined} />
      {comparison ? (
        <ResultsScreen comparison={comparison} units={units} />
      ) : (
        <StartScreen
          units={units}
          routeText={routeText}
          onRouteText={setRouteText}
          signInFailed={arrival.signInFailed}
          onCompared={setComparison}
        />
      )}
    </div>
  );
}
