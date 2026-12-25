import type { Units } from "../lib/units";

interface Props {
  units: Units;
  onUnits: (units: Units) => void;
  onGuide: () => void;
  /** Given everywhere but on the start screen. */
  onRestart?: () => void;
}

const NAMES: [Units, string][] = [
  ["km", "Kilometres"],
  ["mi", "Miles"],
];

export function Header({ units, onUnits, onGuide, onRestart }: Props) {
  return (
    <header className="rk-header" data-screen={onRestart ? "results" : "start"}>
      {onRestart ? (
        <>
          <button type="button" className="rk-header__name" aria-label="routekeeper, new comparison" onClick={onRestart}>
            routekeeper
          </button>
          <button type="button" className="rk-header__link" aria-label="New comparison" onClick={onRestart}>
            <span className="rk-wide">New comparison</span>
            <span className="rk-narrow">New</span>
          </button>
        </>
      ) : (
        <span className="rk-header__name">routekeeper</span>
      )}
      <button type="button" className="rk-header__link rk-header__guide" onClick={onGuide}>Guide</button>
      <div className="rk-units" role="group" aria-label="Units">
        {NAMES.map(([unit, name]) => (
          <button key={unit} type="button" aria-label={`${unit}, ${name}`} aria-pressed={units === unit} onClick={() => onUnits(unit)}>
            {unit}
          </button>
        ))}
      </div>
    </header>
  );
}
