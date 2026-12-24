import { useEffect, useRef, useState, type DragEvent } from "react";
import { addFiles } from "../lib/rideFiles";

interface Props {
  files: File[];
  onFiles: (files: File[]) => void;
}

/** A file dropped beside the target would otherwise open and replace the page. */
function useIgnoreStrayDrops() {
  useEffect(() => {
    const ignore = (e: Event) => e.preventDefault();
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);
}

export function FilePicker({ files, onFiles }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  useIgnoreStrayDrops();

  const add = (added: File[]) => {
    const checked = addFiles(files, added);
    setProblems(checked.problems);
    onFiles(checked.files);
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!e.currentTarget.closest("fieldset:disabled")) add([...e.dataTransfer.files]);
  };

  const remove = (file: File) => {
    onFiles(files.filter((f) => f !== file));
    setProblems([]);
    choose.current?.focus();
  };

  return (
    <>
      <button
        ref={choose}
        type="button"
        className="rk-drop"
        data-over={over || undefined}
        onClick={() => input.current?.click()}
        onDragOver={() => setOver(true)}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <strong>Choose files</strong>
        <span className="rk-wide">or drop them here. Add every part if your ride was split.</span>
        <span className="rk-narrow">Add every part if your ride was split</span>
      </button>
      <input
        ref={input}
        type="file"
        accept=".gpx,.fit"
        multiple
        hidden
        aria-label="Ride files"
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = ""; // so the same file can be chosen again
        }}
      />
      <div role="alert" className="rk-note">
        {problems.map((p) => (
          <p key={p} className="rk-problem">{p}</p>
        ))}
      </div>
      {files.length > 0 && (
        <ul className="rk-files" aria-label="Chosen files">
          {files.map((f) => (
            <li key={`${f.name}-${f.size}-${f.lastModified}`}>
              <span>{f.name}</span>
              <button type="button" className="rk-link" aria-label={`Remove ${f.name}`} onClick={() => remove(f)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="rk-note">Your files are used for this comparison and not kept.</p>
    </>
  );
}
