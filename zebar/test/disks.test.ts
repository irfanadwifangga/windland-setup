import { expect, test } from 'bun:test';
import { ownDisks } from '../src/shared/disks';

const disk = (mountPoint: string, fileSystem: string, bytes: number) => ({ mountPoint, fileSystem, totalSpace: { bytes } }) as Parameters<typeof ownDisks>[0][number];
const letters = (disks: ReturnType<typeof disk>[]) => ownDisks(disks).map(({ mountPoint }) => mountPoint);

test('a cloud drive that only passes on the size of a disk is left out', () => {
  expect(letters([disk('C:\\', 'NTFS', 328_137_175_040), disk('D:\\', 'NTFS', 179_552_907_264), disk('G:\\', 'FAT32', 328_137_175_040), disk('H:\\', 'FAT32', 328_137_175_040)])).toEqual(['C:\\', 'D:\\']);
});

test('a USB stick stays, and so do two disks of the same size', () => {
  expect(letters([disk('C:\\', 'NTFS', 500_000_000_000), disk('D:\\', 'NTFS', 500_000_000_000), disk('E:\\', 'FAT32', 31_000_000_000)])).toEqual(['C:\\', 'D:\\', 'E:\\']);
});
