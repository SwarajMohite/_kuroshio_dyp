import {
  CHECKLIST_KEY,
  CLOUD_STATUS_KEY,
  DOCUMENTS_KEY,
  PROFILE_KEY,
  SAVED_KEY,
} from "./storage";
import { getSupabaseBrowserClient } from "./supabase";

export type CloudResult = { synced: boolean; message: string };

export function setCloudStatus(message: string) {
  window.localStorage.setItem(CLOUD_STATUS_KEY, JSON.stringify(message));
  window.dispatchEvent(new Event("sevarth-storage"));
}

function getWorkspace(userMetadata: Record<string, unknown>) {
  const value = userMetadata.sevarth_workspace;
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
    const message = "Supabase env is not configured; this item is saved only in this browser.";
    setCloudStatus(message);
    return { synced: false, message };
  }

  try {
    const current = await client.auth.getSession();
    if (current.error) throw current.error;
    let session = current.data.session;
    if (!session) {
      const anonymous = await client.auth.signInAnonymously();
      if (anonymous.error) throw anonymous.error;
      session = anonymous.data.session;
    }
    if (!session) throw new Error("Supabase did not return a user session.");

    const workspace = getWorkspace(session.user.user_metadata);
    const updated = await client.auth.updateUser({
      data: { sevarth_workspace: { ...workspace, [key]: value } },
    });
    if (updated.error) throw updated.error;

    const message = "Synced to your Supabase anonymous profile.";
    setCloudStatus(message);
    return { synced: true, message };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Supabase request failed.";
    const message = `Supabase sync failed; this item remains in this browser. ${detail}`;
    setCloudStatus(message);
    return { synced: false, message };
  }
}

export async function restoreWorkspace(): Promise<string> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Supabase env is not configured; profile data stays in this browser.";
    setCloudStatus(message);
    return message;
  }

  try {
    const response = await client.auth.getSession();
    if (response.error) throw response.error;
    const workspace = response.data.session
      ? getWorkspace(response.data.session.user.user_metadata)
      : {};
    const entries: Array<[string, string]> = [
      ["profile", PROFILE_KEY],
      ["documents", DOCUMENTS_KEY],
      ["savedSchemes", SAVED_KEY],
      ["checklists", CHECKLIST_KEY],
    ];
    for (const [workspaceKey, storageKey] of entries) {
      const saved = workspace[workspaceKey];
      if (window.localStorage.getItem(storageKey) === null && saved !== undefined) {
        window.localStorage.setItem(storageKey, JSON.stringify(saved));
      }
    }
    window.dispatchEvent(new Event("sevarth-storage"));
    const message = response.data.session
      ? "Supabase profile connected; saved workspace data is available."
      : "No Supabase profile session yet. Saving a profile item will create an anonymous session.";
    setCloudStatus(message);
    return message;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Supabase request failed.";
    const message = `Could not restore the Supabase profile. Local browser data is still available. ${detail}`;
    setCloudStatus(message);
    return message;
  }
}
