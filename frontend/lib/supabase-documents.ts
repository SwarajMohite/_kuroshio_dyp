import { getSupabaseBrowserClient } from "./supabase";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

function getBucketName() {
  return process.env.NEXT_PUBLIC_SUPABASE_DOCUMENTS_BUCKET || "citizen-documents";
}

async function requireSignedInClient() {
  const client = getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured.");

  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(`Could not verify your Supabase session: ${error.message}`);
  if (!data.session) throw new Error("Sign in before uploading or opening a document.");

  return { client, userId: data.session.user.id };
}

export async function uploadDocumentFile(file: File) {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Choose a PDF, JPG, or PNG file.");
  }
  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    throw new Error("Files must be between 1 byte and 8 MB.");
  }

  const { client, userId } = await requireSignedInClient();
  const safeName = file.name.normalize("NFKC").replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${userId}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await client.storage.from(getBucketName()).upload(storagePath, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    throw new Error(
      `Upload failed: ${error.message}. Check that the private "${getBucketName()}" bucket and owner-only policies are configured.`,
    );
  }

  return {
    storagePath,
    contentType: file.type,
    sizeBytes: file.size,
  };
}

export async function removeDocumentFile(storagePath: string) {
  const { client, userId } = await requireSignedInClient();
  if (!storagePath.startsWith(`${userId}/`)) {
    throw new Error("This document does not belong to the signed-in account.");
  }
  const { error } = await client.storage.from(getBucketName()).remove([storagePath]);
  if (error) throw new Error(`Could not delete the stored file: ${error.message}`);
}

export async function getDocumentDownloadUrl(storagePath: string) {
  const { client, userId } = await requireSignedInClient();
  if (!storagePath.startsWith(`${userId}/`)) {
    throw new Error("This document does not belong to the signed-in account.");
  }
  const { data, error } = await client.storage
    .from(getBucketName())
    .createSignedUrl(storagePath, 60);
  if (error) throw new Error(`Could not open the document: ${error.message}`);
  return data.signedUrl;
}
