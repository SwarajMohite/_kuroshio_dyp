import {
  CHECKLIST_KEY,
  CLOUD_STATUS_KEY,
  DOCUMENTS_KEY,
  PROFILE_KEY,
  SAVED_KEY,
  getChecklists,
  getSavedSchemes,
} from "./storage";
import { getSupabaseBrowserClient } from "./supabase";

export type CloudResult = { synced: boolean; message: string; requiresAuth?: boolean };

export function setCloudStatus(message: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CLOUD_STATUS_KEY, JSON.stringify(message));
  window.dispatchEvent(new Event("sevarth-storage"));
}

function getWorkspace(userMetadata: Record<string, unknown> | undefined) {
  const value = userMetadata?.sevarth_workspace;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function syncWorkspaceValue(
  key: "profile" | "documents" | "savedSchemes" | "checklists",
  value: unknown,
): Promise<CloudResult> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Supabase env is not configured; saved locally in this browser.";
    setCloudStatus(message);
    return { synced: false, message };
  }

  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const session = data.session;
    if (!session) {
      const requiresAuth = key === "profile" || key === "documents";
      const message = requiresAuth
        ? "Sign in or create an account to save personal details and documents to Supabase."
        : "Guest mode: saved in this browser. Sign in anytime to sync across devices.";
      setCloudStatus(message);
      return { synced: false, message, requiresAuth };
    }

    const workspace = getWorkspace(session.user.user_metadata);
    const updated = await client.auth.updateUser({
      data: { sevarth_workspace: { ...workspace, [key]: value } },
    });
    if (updated.error) throw updated.error;

    const message = `Synced to your Sevarth account (${session.user.email ?? "signed in"}).`;
    setCloudStatus(message);
    return { synced: true, message };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Supabase request failed.";
    const message = `Sync failed; item remains in this browser. ${detail}`;
    setCloudStatus(message);
    return { synced: false, message };
  }
}

export async function restoreWorkspace(): Promise<string> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Supabase env is not configured; running in Guest Mode (browser storage).";
    setCloudStatus(message);
    return message;
  }

  try {
    const response = await client.auth.getSession();
    if (response.error) throw response.error;
    const session = response.data.session;
    if (!session) {
      const message = "Guest Mode active. Browse schemes, use Sahayak AI, and save checklists locally.";
      setCloudStatus(message);
      return message;
    }

    const workspace = getWorkspace(session.user.user_metadata);

    // Merge guest-saved schemes & checklists into cloud workspace if present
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

    window.localStorage.setItem(SAVED_KEY, JSON.stringify(mergedSaved));
    window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(mergedChecklists));

    if (workspace.profile !== undefined) {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(workspace.profile));
    }
    if (workspace.documents !== undefined) {
      window.localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(workspace.documents));
    }

    // Persist merged guest items back to Supabase if needed
    if (
      mergedSaved.length !== cloudSaved.length ||
      mergedChecklists.length !== cloudChecklists.length
    ) {
      await client.auth.updateUser({
        data: {
          sevarth_workspace: {
            ...workspace,
            savedSchemes: mergedSaved,
            checklists: mergedChecklists,
          },
        },
      });
    }

    window.dispatchEvent(new Event("sevarth-storage"));
    const message = `Signed in as ${session.user.email ?? "Citizen"}. Workspace synced with Supabase.`;
    setCloudStatus(message);
    return message;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Supabase request failed.";
    const message = `Could not restore Supabase workspace. Local browser data is still available. ${detail}`;
    setCloudStatus(message);
    return message;
  }
}
