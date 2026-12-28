// #154: a refused upload is told apart from "this file is already there"
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({ uploadBytesResumable: vi.fn(), getMetadata: vi.fn() }));

vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytesResumable: sdk.uploadBytesResumable,
  getMetadata: sdk.getMetadata,
  getDownloadURL: vi.fn(),
  deleteObject: vi.fn(),
}));
vi.mock('./firebase.service', () => ({ getFirebaseStorage: () => ({}) }));

const { uploadVideo } = await import('./storage.service');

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
