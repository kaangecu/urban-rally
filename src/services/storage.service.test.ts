// #154: a refused upload is told apart from "this file is already there"
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ uploadBytesResumable: vi.fn(), getMetadata: vi.fn(), compress: vi.fn() }));

vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytesResumable: sdk.uploadBytesResumable,
  getMetadata: sdk.getMetadata,
  getDownloadURL: vi.fn(),
  deleteObject: vi.fn(),
}));
vi.mock('./firebase.service', () => ({ getFirebaseStorage: () => ({}) }));
vi.mock('browser-image-compression', () => ({ default: sdk.compress }));

const { compressImage, uploadImage, uploadVideo } = await import('./storage.service');

/** An upload task that fails with the given Storage code */
const failingUpload = (code: string) => ({
  on: (_event: string, _progress: unknown, onError: (error: unknown) => void) => onError({ code }),
});

describe('upload refusals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.uploadBytesResumable.mockReturnValue(failingUpload('storage/unauthorized'));
  });

  it('keeps storage/unauthorized when the file is already there', async () => {
    sdk.getMetadata.mockResolvedValue({ contentType: 'video/mp4' });

    await expect(uploadVideo(new File(['x'], 'v.mp4'), 'submissions/o/e/t/task')).rejects.toMatchObject({ code: 'storage/unauthorized' });
  });

  it('reports storage/upload-refused when the rules refused and nothing is there', async () => {
    sdk.getMetadata.mockRejectedValue({ code: 'storage/object-not-found' });

    await expect(uploadVideo(new File(['x'], 'v.mp4'), 'submissions/o/e/t/task')).rejects.toMatchObject({ code: 'storage/upload-refused' });
  });
});

// #169
describe('photo compression', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads its worker from the app, not from a third-party CDN', async () => {
    const photo = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    sdk.compress.mockResolvedValue(photo);

    await compressImage(photo);

    const { libURL, useWebWorker } = sdk.compress.mock.calls[0][1] as { libURL?: string; useWebWorker?: boolean };
    // Without a libURL the library fetches its worker from cdn.jsdelivr.net
    if (useWebWorker !== false) {
      expect(libURL).toBeTruthy();
      expect(new URL(libURL!).origin).toBe(location.origin);
    }
  });

  it('refuses a photo still over 5 MB after compression with storage/file-too-large, before uploading', async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024)], 'p.heic', { type: 'image/heic' });
    sdk.compress.mockRejectedValue(new Error('cannot decode HEIC'));

    await expect(uploadImage(big, 'submissions/o/e/t/task')).rejects.toMatchObject({ code: 'storage/file-too-large' });
    expect(sdk.uploadBytesResumable).not.toHaveBeenCalled();
  });
});
