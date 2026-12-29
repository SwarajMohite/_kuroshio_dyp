import {
  CHECKLIST_KEY,
  CLOUD_STATUS_KEY,
  DOCUMENTS_KEY,
  PROFILE_KEY,
  ROADMAP_PROGRESS_KEY,
  SAVED_AI_KEY,
  SAVED_KEY,
  getChecklists,
  getSavedAiResponses,
  getSavedSchemes,
} from "./storage";
import { getSupabaseBrowserClient } from "./supabase";

export type CloudResult = { synced: boolean; message: string; requiresAuth?: boolean };

export function setCloudStatus(message: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CLOUD_STATUS_KEY, JSON.stringify(message));
  window.dispatchEvent(new Event("sevarth-storage"));
}

export function clearCloudSyncStatus() {
  setCloudStatus("Guest Mode active.");
}

function getWorkspace(userMetadata: Record<string, unknown> | undefined) {
  const value = userMetadata?.sevarth_workspace;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

let syncQueue: Promise<unknown> = Promise.resolve();

export type WorkspaceSyncKey =
  | "profile"
  | "documents"
  | "savedSchemes"
  | "checklists"
  | "savedResponses"
  | "roadmapProgress";

export function syncWorkspaceValue(
  key: WorkspaceSyncKey,
  value: unknown,
): Promise<CloudResult> {
  const run = syncQueue.then(() => _performSync(key, value));
  syncQueue = run.catch(() => { });
  return run;
}

async function _performSync(
  key: WorkspaceSyncKey,
  value: unknown,
): Promise<CloudResult> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Saved locally in this browser.";
    setCloudStatus(message);
    return { synced: false, message };
  }

  try {
    const sessionRes = await client.auth.getSession();
    if (sessionRes.error) throw sessionRes.error;
    const session = sessionRes.data.session;
    if (!session) {
      const requiresAuth = key === "profile" || key === "documents";
      const message = requiresAuth
        ? "Sign in or create an account to save personal details and documents."
        : "Saved in this browser. Sign in anytime to sync across devices.";
      setCloudStatus(message);
      return { synced: false, message, requiresAuth };
    }

    // Fetch fresh user metadata so concurrent saves never overwrite each other
    const userRes = await client.auth.getUser();
    const freshUser = userRes.data.user ?? session.user;
    const workspace = getWorkspace(freshUser.user_metadata);
    const updated = await client.auth.updateUser({
      data: { sevarth_workspace: { ...workspace, [key]: value } },
    });
    if (updated.error) throw updated.error;

    const message = `Synced to your account (${freshUser.email ?? "signed in"}).`;
    setCloudStatus(message);
    return { synced: true, message };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Sync request failed.";
    const message = `Saved locally; cloud sync paused. ${detail}`;
    setCloudStatus(message);
    return { synced: false, message };
  }
}

let restoreInFlight: Promise<string> | null = null;

export function restoreWorkspace(): Promise<string> {
  if (restoreInFlight) return restoreInFlight;
  restoreInFlight = _performRestoreWorkspace().finally(() => {
    restoreInFlight = null;
  });
  return restoreInFlight;
}

async function _performRestoreWorkspace(): Promise<string> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Guest Mode active.";
    setCloudStatus(message);
    return message;
  }

  try {
    const response = await client.auth.getSession();
    if (response.error) throw response.error;
    const session = response.data.session;
    if (!session) {
      const message = "Guest Mode active.";
      setCloudStatus(message);
      return message;
    }

    const workspace = getWorkspace(session.user.user_metadata);

    const localSaved = getSavedSchemes();
    const cloudSaved = Array.isArray(workspace.savedSchemes)
      ? (workspace.savedSchemes as string[])
      : [];
    const mergedSaved = Array.from(new Set([...cloudSaved, ...localSaved]));

    const localChecklists = getChecklists();
    const cloudChecklists = Array.isArray(workspace.checklists)
      ? (workspace.checklists as Array<{ schemeSlug: string }>)
      : [];
    const mergedChecklists = [
      ...localChecklists,
      ...cloudChecklists.filter(
        (c) => !localChecklists.some((l) => l.schemeSlug === c.schemeSlug),
      ),
    ];

    const localResponses = getSavedAiResponses();
    const cloudResponses = Array.isArray(workspace.savedResponses)
      ? (workspace.savedResponses as Array<{ id: string }>)
      : [];
    const mergedResponses = [
      ...localResponses,
      ...cloudResponses.filter(
        (r) => !localResponses.some((l) => l.id === r.id),
      ),
    ];

    window.localStorage.setItem(SAVED_KEY, JSON.stringify(mergedSaved));
    window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(mergedChecklists));
    window.localStorage.setItem(SAVED_AI_KEY, JSON.stringify(mergedResponses));

    if (workspace.profile !== undefined) {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(workspace.profile));
    }
    if (workspace.documents !== undefined) {
      window.localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(workspace.documents));
    }
    if (workspace.roadmapProgress !== undefined) {
      window.localStorage.setItem(
        ROADMAP_PROGRESS_KEY,
        JSON.stringify(workspace.roadmapProgress),
      );
    }

    if (
      mergedSaved.length !== cloudSaved.length ||
      mergedChecklists.length !== cloudChecklists.length ||
      mergedResponses.length !== cloudResponses.length
    ) {
      await client.auth.updateUser({
        data: {
          sevarth_workspace: {
            ...workspace,
            savedSchemes: mergedSaved,
            checklists: mergedChecklists,
            savedResponses: mergedResponses,
          },
        },
      });
    }

    window.dispatchEvent(new Event("sevarth-storage"));
    const message = `Signed in as ${session.user.email ?? "Citizen"}.`;
    setCloudStatus(message);
    return message;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Sync failed.";
    const message = `Local browser data is active. ${detail}`;
    setCloudStatus(message);
    return message;
  }
}
