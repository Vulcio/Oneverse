/**
 * The files dropped on a page, folders and all (issue #40): a dropped
 * folder is read through, its folders inside it too. Where the browser
 * can't read folders, the files dropped as they are. What a computer keeps
 * in a folder for itself (.DS_Store, Thumbs.db) is left out.
 */
export async function droppedFiles(transfer: DataTransfer, leaveOut: (folder: string) => boolean = () => false): Promise<File[]> {
  const entries = Array.from(transfer.items ?? [])
    .map((item) => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => !!entry);
  if (entries.length === 0) return Array.from(transfer.files ?? []);
  const files: File[] = [];
  await Promise.all(entries.map((entry) => readEntry(entry, files, leaveOut)));
  return files;
}

async function readEntry(entry: FileSystemEntry, into: File[], leaveOut: (folder: string) => boolean): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File | null>((resolve) => (entry as FileSystemFileEntry).file(resolve, () => resolve(null)));
    if (file) into.push(file);
    return;
  }
  if (!entry.isDirectory) return;
  const itsOwn = (name: string) => name.startsWith(".") || /^(thumbs\.db|desktop\.ini)$/i.test(name);
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // A folder's entries come a hundred or so at a time, until an empty batch.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])));
    if (batch.length === 0) return;
    await Promise.all(batch.filter((child) => !itsOwn(child.name) && !(child.isDirectory && leaveOut(child.name))).map((child) => readEntry(child, into, leaveOut)));
  }
}
