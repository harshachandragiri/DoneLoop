import { fitFolder, folderPath } from '@doneloop/shared';

/** A file to upload, and the folder it goes to. */
export interface Put { file: File; folder: string }
/** A folder can hold hundreds of files, and each page costs money to read. */
export const MOST = 20;
const READABLE = /\.(pdf|png|jpe?g)$/i;
/** Leaves out files that cannot be read, and hidden ones such as .DS_Store without a word. */
export function sortOut(all: Put[]): { puts: Put[]; skipped: number } {
  const seen = all.filter((p) => !p.file.name.startsWith('.'));
  const puts = seen.filter((p) => READABLE.test(p.file.name));
  return { puts, skipped: seen.length - puts.length };
}
/** Files chosen with "Upload folder" carry their path, such as "SQL/Joins/notes.pdf". */
export const fromPicker = (files: File[], into: string): Put[] =>
  files.map((file) => ({ file, folder: fitFolder(folderPath(into, ...file.webkitRelativePath.split('/').slice(0, -1))) }));

const entries = (dir: FileSystemDirectoryEntry) => new Promise<FileSystemEntry[]>((done, fail) => {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  // The browser hands them out in parts, and an empty part is the end.
  const more = () => reader.readEntries((part) => {
    if (!part.length) return done(all);
    all.push(...part);
    more();
  }, fail);
  more();
});
async function walk(entry: FileSystemEntry, into: string): Promise<Put[]> {
  if (entry.isFile) return [{ file: await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)), folder: into }];
  const inside = await entries(entry as FileSystemDirectoryEntry);
  const folder = fitFolder(folderPath(into, entry.name));
  return (await Promise.all(inside.map((e) => walk(e, folder)))).flat();
}
/** Dropped files and folders. The list is empty once the drop is over, so it is read before anything waits. */
export function fromDrop(data: DataTransfer, into: string): Promise<Put[]> {
  const found = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => Boolean(e));
  if (!found.length) return Promise.resolve([...data.files].map((file) => ({ file, folder: into })));
  return Promise.all(found.map((e) => walk(e, into))).then((l) => l.flat());
}
