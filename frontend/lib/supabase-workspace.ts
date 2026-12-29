import {
  CHECKLIST_KEY,
  CLOUD_STATUS_KEY,
  DOCUMENTS_KEY,
  PROFILE_KEY,
  SAVED_AI_KEY,
  SAVED_KEY,
  getChecklists,
  getSavedAiResponses,
  getSavedSchemes,
} from "./storage";
import { getSupabaseBrowserClient } from "./supabase";

export type CloudResult = {
  synced: boolean;
  message: string;
  requiresAuth?: boolean;
  persistence: "database" | "auth-metadata" | "local";
};
const ACTIVE_ACCOUNT_KEY = "sevarth:v1:active-account";
const WORKSPACE_TABLE = "citizen_workspace_items";
let workspaceTableMissingReason = "";
type WorkspaceCollection =
  | "profile"
  | "documents"
  | "savedSchemes"
  | "checklists"
  | "savedResponses";

type WorkspaceItem = {
  user_id: string;
  collection: WorkspaceCollection;
  item_id: string;
  sort_order: number;
  payload: unknown;
  updated_at: string;
};

export function setCloudStatus(message: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CLOUD_STATUS_KEY, JSON.stringify(message));
  window.dispatchEvent(new Event("sevarth-storage"));
}

export function clearAccountWorkspace() {
  if (typeof window === "undefined") return;
  for (const key of [
    CHECKLIST_KEY,
    DOCUMENTS_KEY,
    PROFILE_KEY,
    SAVED_AI_KEY,
    SAVED_KEY,
    ACTIVE_ACCOUNT_KEY,
  ]) {
    window.localStorage.removeItem(key);
  }
  window.dispatchEvent(new Event("sevarth-storage"));
}

function getWorkspace(userMetadata: Record<string, unknown> | undefined) {
  const value = userMetadata?.sevarth_workspace;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unknown Supabase error.";
}

function rememberMissingWorkspaceTable(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return;
  const code = error.code;
  const message = "message" in error ? error.message : undefined;
  if (
    (code === "PGRST205" || code === "42P01") &&
    typeof message === "string"
  ) {
    workspaceTableMissingReason = message;
  }
}

function itemsForCollection(
  collection: WorkspaceCollection,
  value: unknown,
): Array<{ item_id: string; sort_order: number; payload: unknown }> {
  if (collection === "profile") {
    return [{ item_id: "profile", sort_order: 0, payload: value }];
  }
  if (!Array.isArray(value)) return [];

  return value.flatMap((item, sort_order) => {
    if (collection === "savedSchemes") {
      return typeof item === "string" && item
        ? [{ item_id: item, sort_order, payload: item }]
        : [];
    }
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const itemId =
      collection === "documents"
        ? record.id
        : collection === "checklists"
          ? record.schemeSlug
          : record.id;
    if (typeof itemId !== "string" || !itemId) return [];
    return [{
      item_id: itemId,
      sort_order,
      payload: item,
    }];
  });
}

async function readTableWorkspace(userId: string) {
  if (workspaceTableMissingReason) {
    throw new Error(workspaceTableMissingReason);
  }
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured.");
  const { data, error } = await client
    .from(WORKSPACE_TABLE)
    .select("collection,item_id,sort_order,payload")
    .eq("user_id", userId)
    .order("collection")
    .order("sort_order");
  if (error) {
    rememberMissingWorkspaceTable(error);
    throw error;
  }

  const workspace: Record<string, unknown> = {};
  for (const row of data ?? []) {
    if (row.collection === "profile" && row.item_id === "profile") {
      workspace.profile = row.payload;
      continue;
    }
    const collection = row.collection as WorkspaceCollection;
    if (!Array.isArray(workspace[collection])) workspace[collection] = [];
    (workspace[collection] as unknown[]).push(row.payload);
  }
  return workspace;
}

async function writeTableCollection(
  userId: string,
  collection: WorkspaceCollection,
  value: unknown,
) {
  if (workspaceTableMissingReason) {
    throw new Error(workspaceTableMissingReason);
  }
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured.");

  const current = itemsForCollection(collection, value);
  const { data: existing, error: readError } = await client
    .from(WORKSPACE_TABLE)
    .select("item_id")
    .eq("user_id", userId)
    .eq("collection", collection);
  if (readError) {
    rememberMissingWorkspaceTable(readError);
    throw readError;
  }

  if (current.length > 0) {
    const rows: WorkspaceItem[] = current.map((item) => ({
      user_id: userId,
      collection,
      ...item,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await client
      .from(WORKSPACE_TABLE)
      .upsert(rows, { onConflict: "user_id,collection,item_id" });
    if (error) {
      rememberMissingWorkspaceTable(error);
      throw error;
    }
  }

  const currentIds = new Set(current.map((item) => item.item_id));
  const staleIds = (existing ?? [])
    .map((row) => row.item_id)
    .filter((itemId) => !currentIds.has(itemId));
  if (staleIds.length > 0) {
    const { error } = await client
      .from(WORKSPACE_TABLE)
      .delete()
      .eq("user_id", userId)
      .eq("collection", collection)
      .in("item_id", staleIds);
    if (error) {
      rememberMissingWorkspaceTable(error);
      throw error;
    }
  }
}

async function writeLegacyValue(
  key: WorkspaceCollection,
  value: unknown,
) {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured.");
  const userRes = await client.auth.getUser();
  if (userRes.error) throw userRes.error;
  const workspace = getWorkspace(userRes.data.user?.user_metadata);
  const { error } = await client.auth.updateUser({
    data: { sevarth_workspace: { ...workspace, [key]: value } },
  });
  if (error) throw error;
}

let syncQueue: Promise<unknown> = Promise.resolve();

export function syncWorkspaceValue(
  key: WorkspaceCollection,
  value: unknown,
): Promise<CloudResult> {
  const run = syncQueue.then(() => _performSync(key, value));
  syncQueue = run.catch(() => {});
  return run;
}

async function _performSync(
  key: WorkspaceCollection,
  value: unknown,
): Promise<CloudResult> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    const message = "Saved locally in this browser.";
    setCloudStatus(message);
    return { synced: false, message, persistence: "local" };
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
      return { synced: false, message, requiresAuth, persistence: "local" };
    }

    try {
      await writeTableCollection(session.user.id, key, value);
      const message = `Synced to your Supabase database (${session.user.email ?? "signed in"}).`;
      setCloudStatus(message);
      return { synced: true, message, persistence: "database" };
    } catch (tableError) {
      await writeLegacyValue(key, value);
      const message =
        `Database-table sync failed; saved to Supabase Auth metadata as a fallback. ` +
        `Check "${WORKSPACE_TABLE}" and its RLS policies: ${errorMessage(tableError)}`;
      setCloudStatus(message);
      return { synced: true, message, persistence: "auth-metadata" };
    }
  } catch (error) {
    const message = `Saved locally; cloud sync paused. ${errorMessage(error)}`;
    setCloudStatus(message);
    return { synced: false, message, persistence: "local" };
  }
}

export async function restoreWorkspace(): Promise<string> {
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
      if (window.localStorage.getItem(ACTIVE_ACCOUNT_KEY)) {
        clearAccountWorkspace();
      }
      const message = "Guest Mode active.";
      setCloudStatus(message);
      return message;
    }

    const legacyWorkspace = getWorkspace(session.user.user_metadata);
    let workspace = legacyWorkspace;
    let databaseAvailable = true;
    let databaseWarning = "";
    try {
      workspace = { ...legacyWorkspace, ...(await readTableWorkspace(session.user.id)) };
    } catch (error) {
      databaseAvailable = false;
      databaseWarning = errorMessage(error);
    }
    const previousAccountId = window.localStorage.getItem(ACTIVE_ACCOUNT_KEY);
    const canMergeLocalData =
      previousAccountId === null || previousAccountId === session.user.id;

    const localSaved = canMergeLocalData ? getSavedSchemes() : [];
    const cloudSaved = Array.isArray(workspace.savedSchemes)
      ? (workspace.savedSchemes as string[])
      : [];
    const mergedSaved = Array.from(new Set([...cloudSaved, ...localSaved]));

    const localChecklists = canMergeLocalData ? getChecklists() : [];
    const cloudChecklists = Array.isArray(workspace.checklists)
      ? (workspace.checklists as Array<{ schemeSlug: string }>)
      : [];
    const mergedChecklists = [
      ...localChecklists,
      ...cloudChecklists.filter(
        (c) => !localChecklists.some((l) => l.schemeSlug === c.schemeSlug),
      ),
    ];

    const localResponses = canMergeLocalData ? getSavedAiResponses() : [];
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
    } else if (!canMergeLocalData) {
      window.localStorage.removeItem(PROFILE_KEY);
    }
    if (workspace.documents !== undefined) {
      window.localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(workspace.documents));
    } else if (!canMergeLocalData) {
      window.localStorage.removeItem(DOCUMENTS_KEY);
    }
    window.localStorage.setItem(ACTIVE_ACCOUNT_KEY, session.user.id);

    const mergedWorkspace: Record<string, unknown> = {
      ...workspace,
      savedSchemes: mergedSaved,
      checklists: mergedChecklists,
      savedResponses: mergedResponses,
    };
    if (databaseAvailable) {
      try {
        for (const key of [
          "profile",
          "documents",
          "savedSchemes",
          "checklists",
          "savedResponses",
        ] as const) {
          if (mergedWorkspace[key] !== undefined) {
            await writeTableCollection(session.user.id, key, mergedWorkspace[key]);
          }
        }
      } catch (error) {
        databaseAvailable = false;
        databaseWarning = errorMessage(error);
      }
    }
    if (!databaseAvailable) {
      const { error } = await client.auth.updateUser({
        data: { sevarth_workspace: mergedWorkspace },
      });
      if (error) throw error;
    }

    window.dispatchEvent(new Event("sevarth-storage"));
    const message = databaseAvailable
      ? `Signed in as ${session.user.email ?? "Citizen"}; workspace loaded from Supabase database.`
      : `Signed in as ${session.user.email ?? "Citizen"}; using Auth metadata fallback because "${WORKSPACE_TABLE}" is not accessible: ${databaseWarning}`;
    setCloudStatus(message);
    return message;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Sync failed.";
    const message = `Local browser data is active. ${detail}`;
    setCloudStatus(message);
    return message;
  }
}
