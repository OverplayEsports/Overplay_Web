// Supabase Edge Function: r2-upload
// Desplegar en Supabase -> Edge Functions -> "r2-upload"
// Configurar estos Secrets en Supabase Dashboard -> Edge Functions -> Secrets:
//   R2_ACCOUNT_ID
//   R2_BUCKET_NAME          (ej: imagenesoverplay)
//   R2_ACCESS_KEY_ID        (NUEVA clave rotada de Cloudflare R2)
//   R2_SECRET_ACCESS_KEY    (NUEVO secreto rotado de Cloudflare R2)
//   R2_PUBLIC_URL           (ej: https://pub-def6d9ceb4ef4e8f84ee8a391d2b0b27.r2.dev)
//   SUPABASE_URL            (ya provista por Supabase)
//   SUPABASE_SERVICE_ROLE_KEY (ya provista por Supabase)

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { S3Client, PutObjectCommand } from "npm:@aws-sdk/client-s3@3";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const PUBLIC_FOLDERS = new Set(["tournament-registrations"]);
const ADMIN_FOLDERS = new Set([
  "about",
  "allies",
  "champions",
  "competitive",
  "cta",
  "events",
  "hero",
  "home-clips",
  "news",
]);

const ALLOWED_IMAGE_PDF = new Set(["png", "jpg", "jpeg", "webp", "gif", "pdf"]);
const ALLOWED_ADMIN_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif", "pdf", "mp4", "webm"]);

const MAX_PUBLIC_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ADMIN_BYTES = 50 * 1024 * 1024; // 50 MB (para clips MP4 del Home)

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const rawFolder = String(formData.get("folder") || "tournament-registrations").trim();

    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ error: "No se recibió ningún archivo" }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const isPublicFolder = PUBLIC_FOLDERS.has(rawFolder);
    const isAdminFolder = ADMIN_FOLDERS.has(rawFolder);

    if (!isPublicFolder && !isAdminFolder) {
      return new Response(JSON.stringify({ error: "Carpeta de destino no autorizada" }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    // Para carpetas de administración (Builder), exigir sesión autenticada y aprobada en builder_users
    if (isAdminFolder) {
      const authHeader = req.headers.get("Authorization") || "";
      const token = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (!token) {
        return new Response(JSON.stringify({ error: "No autorizado: falta token de sesión" }), {
          status: 401,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }

      const supabaseAdmin = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
      );

      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
      if (userErr || !userData?.user?.email) {
        return new Response(JSON.stringify({ error: "Sesión inválida o expirada" }), {
          status: 401,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }

      const { data: builderUser } = await supabaseAdmin
        .from("builder_users")
        .select("status, role")
        .eq("email", userData.user.email.toLowerCase())
        .single();

      if (!builderUser || builderUser.status !== "approved") {
        return new Response(JSON.stringify({ error: "Usuario no aprobado en el Builder" }), {
          status: 403,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }
    }

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const allowedSet = isAdminFolder ? ALLOWED_ADMIN_EXT : ALLOWED_IMAGE_PDF;
    if (!allowedSet.has(ext)) {
      return new Response(JSON.stringify({ error: `Extensión no permitida (.${ext})` }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const maxBytes = isAdminFolder ? MAX_ADMIN_BYTES : MAX_PUBLIC_BYTES;
    if (file.size > maxBytes) {
      return new Response(
        JSON.stringify({
          error: `Archivo demasiado grande (máx. ${Math.round(maxBytes / (1024 * 1024))} MB)`,
        }),
        {
          status: 413,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        }
      );
    }

    const accountId = Deno.env.get("R2_ACCOUNT_ID")!;
    const bucketName = Deno.env.get("R2_BUCKET_NAME") || "imagenesoverplay";
    const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID")!;
    const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY")!;
    const publicUrl = (Deno.env.get("R2_PUBLIC_URL") || "").replace(/\/$/, "");

    const cleanBase = file.name
      .replace(/\.[^/.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .toLowerCase()
      .slice(0, 48);
    const key = `${rawFolder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${cleanBase}.${ext}`;

    const s3 = new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });

    const bytes = new Uint8Array(await file.arrayBuffer());
    await s3.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: bytes,
        ContentType: file.type || "application/octet-stream",
        CacheControl: "public, max-age=31536000, immutable",
      })
    );

    return new Response(JSON.stringify({ url: `${publicUrl}/${key}`, key }), {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[r2-upload] Error:", err);
    return new Response(JSON.stringify({ error: err?.message || "Error interno al subir archivo" }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
});
