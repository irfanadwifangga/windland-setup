import type { DiskOutput } from 'zebar';

/**
 * Without the drives that Google Drive adds. It says that they are as big as the disk where it keeps
 * its files, and what you have left in there is not known. (FAT32, which no disk of that size is.)
 */
export function ownDisks(disks: DiskOutput['disks']) {
  return disks.filter(
    ({ fileSystem, totalSpace }) => fileSystem !== 'FAT32' || !disks.some(other => other.fileSystem !== 'FAT32' && other.totalSpace.bytes === totalSpace.bytes),
  );
}
