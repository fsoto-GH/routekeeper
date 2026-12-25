export const MAX_FILES = 5;
export const MAX_FILE_MB = 15;
export const MAX_TOTAL_MB = 30;

export interface FileCheck {
  files: File[];
  problems: string[];
}

const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** Add files to the list, leaving out the ones the server would refuse. */
export function addFiles(current: File[], added: Iterable<File>): FileCheck {
  const files = [...current];
  const problems: string[] = [];
  let tooMany = false;
  let tooBig = false;
  let total = files.reduce((sum, f) => sum + f.size, 0);
  for (const file of added) {
    if (files.some((f) => same(f, file))) continue;
    if (!/\.(gpx|fit)$/i.test(file.name)) problems.push(`${file.name} is not a GPX or FIT file.`);
    else if (file.size === 0) problems.push(`${file.name} is empty.`);
    else if (file.size > MAX_FILE_MB * 1_000_000) problems.push(`${file.name} is larger than ${MAX_FILE_MB} MB.${/\.gpx$/i.test(file.name) ? " The FIT file of the same ride is much smaller." : ""}`);
    else if (files.length >= MAX_FILES) tooMany = true;
    else if (total + file.size > MAX_TOTAL_MB * 1_000_000) tooBig = true;
    else {
      files.push(file);
      total += file.size;
    }
  }
  if (tooMany) problems.push(`You can add up to ${MAX_FILES} files.`);
  if (tooBig) problems.push(`The files can be up to ${MAX_TOTAL_MB} MB together.`);
  return { files, problems };
}
