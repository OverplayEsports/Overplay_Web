import DOMPurify from "dompurify";

const TRUSTED_IFRAME_HOSTS = new Set([
  "www.youtube.com",
  "youtube.com",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
  "youtu.be",
  "player.vimeo.com",
  "player.twitch.tv",
  "clips.twitch.tv",
]);

let hookRegistered = false;

function ensureIframeHook() {
  if (hookRegistered || typeof window === "undefined") return;
  DOMPurify.addHook("uponSanitizeElement", (node, data) => {
    if (data.tagName === "iframe") {
      const el = node as HTMLElement;
      const src = el.getAttribute("src") || "";
      try {
        const parsed = new URL(src);
        if (parsed.protocol !== "https:" || !TRUSTED_IFRAME_HOSTS.has(parsed.hostname.toLowerCase())) {
          el.remove();
        }
      } catch {
        el.remove();
      }
    }
  });
  hookRegistered = true;
}

/**
 * Sanitiza HTML de noticias (WordPress / Supabase) previniendo XSS
 * y permitiendo iframes únicamente de plataformas de video confiables.
 */
export function sanitizeHtml(dirtyHtml: string): string {
  if (!dirtyHtml) return "";
  ensureIframeHook();
  return DOMPurify.sanitize(dirtyHtml, {
    ADD_TAGS: ["iframe"],
    ADD_ATTR: [
      "allow",
      "allowfullscreen",
      "frameborder",
      "scrolling",
      "referrerpolicy",
      "loading",
    ],
    FORBID_TAGS: ["script", "style", "object", "embed", "form", "input"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus"],
  });
}

/**
 * Escapa caracteres HTML especiales antes de interpolar datos de usuario en correos.
 */
export function escapeHtml(value: string | undefined | null): string {
  if (!value) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Valida que un enlace use un protocolo seguro (https, http, mailto o ruta interna).
 * Bloquea esquemas peligrosos como javascript:, data:, vbscript:.
 */
export function sanitizeUrl(url?: string | null): string {
  if (!url) return "#";
  const trimmed = url.trim();
  if (!trimmed || trimmed === "#") return "#";
  if (trimmed.startsWith("#/") || trimmed.startsWith("/")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    ) {
      return trimmed;
    }
    return "#";
  } catch {
    // Si alguien guardó "twitch.tv/usuario" sin protocolo, anteponer https://
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return "#";
  }
}

export const MAX_UPLOAD_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB por archivo
export const MAX_UPLOAD_TOTAL_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB en total
