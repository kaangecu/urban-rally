import { useUpdatePrompt } from '../hooks/useUpdatePrompt';

/** "Update ready" toast. Updating reloads the page; the session and team survive it. */
export function UpdatePrompt() {
  const { updateReady, update, dismiss } = useUpdatePrompt();
  if (!updateReady) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-24 z-[1000] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-gray-900/95 p-4 text-white shadow-xl"
    >
      <p className="flex-1 text-sm">A new version is ready.</p>
      <button type="button" onClick={dismiss} className="min-h-11 rounded-lg px-3 text-sm text-gray-300">
        Later
      </button>
      <button type="button" onClick={() => void update()} className="min-h-11 rounded-lg bg-pink-600 px-4 text-sm font-semibold">
        Update
      </button>
    </div>
  );
}
