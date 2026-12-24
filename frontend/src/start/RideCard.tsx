import type { Units } from "../lib/units";
import { FilePicker } from "./FilePicker";
import { RidePicker } from "./RidePicker";
import type { useAccount } from "./useAccount";

export type RideTab = "rwgps" | "file";

interface Props {
  tab: RideTab;
  onTab: (tab: RideTab) => void;
  account: ReturnType<typeof useAccount>;
  signInFailed: boolean;
  onConnect: () => void;
  rideId: string | null;
  onRide: (id: string | null) => void;
  files: File[];
  onFiles: (files: File[]) => void;
  units: Units;
}

const TABS: [RideTab, string][] = [
  ["rwgps", "RideWithGPS"],
  ["file", "GPX or FIT file"],
];

export function RideCard({ tab, onTab, files, onFiles, ...picker }: Props) {
  return (
    <section className="rk-panel" aria-labelledby="ride-title">
      <h2 id="ride-title">Your ride</h2>
      <div className="rk-tabs" role="group" aria-label="Where your ride comes from">
        {TABS.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>
            {name}
          </button>
        ))}
      </div>
      {tab === "file" ? <FilePicker files={files} onFiles={onFiles} /> : <RidePicker {...picker} />}
    </section>
  );
}
