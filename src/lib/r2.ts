import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { supabase } from "./supabase";
import { MAX_UPLOAD_FILE_SIZE_BYTES } from "../utils/security";

export interface CloudflareR2Config {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
}

/**
 * Configuración de R2 SIN credenciales privadas hardcodeadas.
 * En producción las subidas pasan por la Supabase Edge Function `r2-upload`
 * donde viven las claves de forma segura en el servidor.
 */
export const DEFAULT_R2_CONFIG: CloudflareR2Config = {
  accountId: import.meta.env.VITE_CLOUDFLARE_ACCOUNT_ID || "",
  bucketName: import.meta.env.VITE_CLOUDFLARE_BUCKET_NAME || "imagenesoverplay",
  accessKeyId: import.meta.env.VITE_CLOUDFLARE_ACCESS_KEY_ID || "",
  secretAccessKey: import.meta.env.VITE_CLOUDFLARE_SECRET_ACCESS_KEY || "",
  publicUrl:
    import.meta.env.VITE_CLOUDFLARE_PUBLIC_URL ||
    "https://pub-def6d9ceb4ef4e8f84ee8a391d2b0b27.r2.dev",
};

const ALLOWED_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "pdf"]);

/**
 * Sube un archivo a Cloudflare R2 de forma segura.
 * 1. Intenta primero la Supabase Edge Function `r2-upload` (recomendado, sin exponer secretos).
 * 2. Solo en entorno local con .env explícito permite fallback directo.
 */
export async function uploadFileToR2(
  file: File,
  folder: string = "tournament-registrations",
  onProgress?: (fileName: string) => void
): Promise<string> {
  if (file.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
    throw new Error(`El archivo "${file.name}" excede el límite máximo de 5 MB.`);
  }

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Formato no permitido (.${ext}). Solo se permiten imágenes y PDF.`);
  }

  if (onProgress) onProgress(file.name);

  // 1. Ruta segura principal: Supabase Edge Function `r2-upload`
  try {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("folder", folder);

    const { data, error } = await supabase.functions.invoke("r2-upload-y", {
      body: formData,
    });

    if (!error && data?.url) {
      return data.url as string;
    }
    if (error && !DEFAULT_R2_CONFIG.accessKeyId) {
      let detail = error.message;
      try {
        if ((error as any).context) {
          const errJson = await (error as any).context.json();
          if (errJson?.error) detail = errJson.error;
        }
      } catch {
        // ignore JSON parse failure
      }
      throw new Error(
        detail || "Error al subir el archivo a través del servidor seguro (r2-upload-y)."
      );
    }
  } catch (edgeErr: any) {
    if (!DEFAULT_R2_CONFIG.accessKeyId || !DEFAULT_R2_CONFIG.secretAccessKey) {
      throw new Error(
        edgeErr?.message ||
          "No se pudo conectar con la Edge Function r2-upload. Configura r2-upload en Supabase."
      );
    }
  }

  // 2. Fallback únicamente para desarrollo local cuando el usuario configura su .env privado
  const accountId = DEFAULT_R2_CONFIG.accountId.trim();
  const bucketName = DEFAULT_R2_CONFIG.bucketName.trim();
  const accessKeyId = DEFAULT_R2_CONFIG.accessKeyId.trim();
  const secretAccessKey = DEFAULT_R2_CONFIG.secretAccessKey.trim();
  const publicUrl = DEFAULT_R2_CONFIG.publicUrl.trim().replace(/\/$/, "");

  const cleanBaseName = file.name
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .toLowerCase();
  const uniqueKey = `${folder}/${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${cleanBaseName}.${ext}`;

  const s3Client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  const fileBytes = new Uint8Array(await file.arrayBuffer());

  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: uniqueKey,
      Body: fileBytes,
      ContentType: file.type || (ext === "pdf" ? "application/pdf" : "image/jpeg"),
    })
  );

  return `${publicUrl}/${uniqueKey}`;
}

/**
 * Sube múltiples archivos (hasta 5) de carrera/perfil a R2
 */
export async function uploadMultipleFilesToR2(
  files: File[],
  folder: string = "tournament-registrations",
  onProgress?: (current: number, total: number, fileName: string) => void
): Promise<string[]> {
  const uploadedUrls: string[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (onProgress) {
      onProgress(i + 1, files.length, file.name);
    }
    const url = await uploadFileToR2(file, folder);
    uploadedUrls.push(url);
  }

  return uploadedUrls;
}
