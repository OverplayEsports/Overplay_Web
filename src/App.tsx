import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import { HomePage } from "./pages/HomePage";
import { AboutPage } from "./pages/AboutPage";
import { EventsPage } from "./pages/EventsPage";
import { CompetitivePage } from "./pages/CompetitivePage";
import { NewsPage } from "./pages/NewsPage";
import { NewsDetailPage } from "./pages/NewsDetailPage";
import { RulesPage } from "./pages/RulesPage";
import { AlliesPage } from "./pages/AlliesPage";

import { TournamentRegistrationModal } from "./components/tournament/TournamentRegistrationModal";
import { fetchTeamGroups } from "./data/team";
import { fetchCompetitiveData } from "./data/roster";
import { fetchPastChampions } from "./data/champions";

export type RouteId = "inicio" | "nosotros" | "eventos" | "reglas" | "competitivo" | "noticias" | "aliados" | "noticia-detalle";

export interface RouteState {
  id: RouteId;
  articleId?: string;
}

function normalizeRoutePath(raw: string): string {
  const withoutHash = raw.replace(/^#\/?/, "/");
  const withLeadingSlash = withoutHash.startsWith("/") ? withoutHash : `/${withoutHash}`;
  const trimmed = withLeadingSlash.replace(/\/+$/, "");
  return trimmed || "/";
}

function parseRoute(pathname: string, hash = ""): RouteState {
  // Compatibilidad con enlaces antiguos tipo #/eventos o #/noticias/:id
  const sourcePath = hash.startsWith("#/") ? hash.slice(1) : pathname;
  const normalized = normalizeRoutePath(sourcePath);
  const rawSegment = normalized.slice(1);
  const lower = rawSegment.toLowerCase().trim();

  if (lower.startsWith("noticias/") || lower.startsWith("noticia/")) {
    const parts = rawSegment.split("/");
    const articleId = parts.slice(1).join("/");
    if (articleId) {
      return { id: "noticia-detalle", articleId };
    }
    return { id: "noticias" };
  }

  if (lower === "nosotros") return { id: "nosotros" };
  if (lower === "eventos") return { id: "eventos" };
  if (
    lower === "reglas" ||
    lower === "reglamento" ||
    lower === "eventos/reglas" ||
    lower === "reglas-torneo"
  ) {
    return { id: "reglas" };
  }
  if (lower === "competitivo") return { id: "competitivo" };
  if (lower === "noticias" || lower === "noticia") return { id: "noticias" };
  if (lower === "aliados") return { id: "aliados" };
  return { id: "inicio" };
}

/**
 * Overplay — Aplicación multi-vista con URLs limpias (History API):
 * - Home (Inicio): /
 * - Vistas dedicadas: /nosotros, /eventos, /reglas, /competitivo, /noticias, /noticias/:id y /aliados.
 */
export default function App() {
  const [routeState, setRouteState] = useState<RouteState>(() =>
    parseRoute(window.location.pathname, window.location.hash)
  );
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(() => {
    return window.location.hash.toLowerCase().includes("inscripcion");
  });

  useEffect(() => {
    // Precarga anticipada en segundo plano para que "Sobre Nosotros" y "Competitivo" estén listos al instante sin parpadeos
    fetchTeamGroups().catch(() => {});
    fetchCompetitiveData().catch(() => {});
    fetchPastChampions().catch(() => {});

    // Si alguien entra con un enlace antiguo con #/ (ej: https://overplay.lat/#/ o #/eventos),
    // lo convertimos automáticamente a URL limpia sin recargar la página.
    const syncCleanInitialUrl = () => {
      const { pathname, search, hash } = window.location;
      if (hash.startsWith("#/")) {
        const cleanPath = normalizeRoutePath(hash);
        window.history.replaceState(null, "", `${cleanPath}${search}`);
      } else if (pathname.length > 1 && pathname.endsWith("/")) {
        window.history.replaceState(null, "", `${pathname.replace(/\/+$/, "")}${search}${hash}`);
      } else if (pathname.toLowerCase() === "/inicio") {
        window.history.replaceState(null, "", `/${search}${hash}`);
      }
    };

    const navigateTo = (targetPath: string, replace = false) => {
      const cleanPath = normalizeRoutePath(targetPath);
      const current = normalizeRoutePath(window.location.pathname);
      if (cleanPath !== current || window.location.hash.startsWith("#/")) {
        if (replace) {
          window.history.replaceState(null, "", cleanPath);
        } else {
          window.history.pushState(null, "", cleanPath);
        }
      }
      setRouteState(parseRoute(cleanPath));
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    syncCleanInitialUrl();

    const handlePopState = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes("inscripcion")) {
        setIsRegistrationOpen(true);
      }
      setRouteState(parseRoute(window.location.pathname, window.location.hash));
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.toLowerCase().includes("inscripcion")) {
        setIsRegistrationOpen(true);
        return;
      }
      if (hash.startsWith("#/")) {
        navigateTo(hash, true);
      }
    };

    const handleDocumentClick = (e: MouseEvent) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) {
        return;
      }

      const rawHref = anchor.getAttribute("href")?.trim();
      if (!rawHref || rawHref === "#" || rawHref === "#contenido") return;
      if (rawHref === "#inscripcion" || rawHref.toLowerCase().includes("inscripcion")) return;

      // Convertir enlaces internos tipo #/eventos o legados tipo #reglas a rutas limpias
      const lowerHref = rawHref.toLowerCase();
      if (rawHref.startsWith("#/")) {
        e.preventDefault();
        navigateTo(rawHref);
        return;
      }
      if (
        lowerHref === "#reglas" ||
        lowerHref === "#reglamento" ||
        lowerHref === "#eventos/reglas" ||
        lowerHref === "#reglas-torneo"
      ) {
        e.preventDefault();
        navigateTo("/reglas");
        return;
      }

      // Ignorar otros anclas internas de la misma página
      if (rawHref.startsWith("#")) return;

      // Interceptar rutas internas absolutas del mismo origen
      try {
        const url = new URL(anchor.href, window.location.origin);
        if (url.origin !== window.location.origin) return;
        if (!url.pathname.startsWith("/")) return;
        e.preventDefault();
        navigateTo(`${url.pathname}${url.search}`);
      } catch {
        // Ignorar URLs inválidas
      }
    };

    const handleOpenRegistrationEvent = () => {
      setIsRegistrationOpen(true);
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("hashchange", handleHashChange);
    document.addEventListener("click", handleDocumentClick);
    window.addEventListener("open-tournament-registration", handleOpenRegistrationEvent);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("hashchange", handleHashChange);
      document.removeEventListener("click", handleDocumentClick);
      window.removeEventListener("open-tournament-registration", handleOpenRegistrationEvent);
    };
  }, []);


  const renderView = () => {
    switch (routeState.id) {
      case "nosotros":
        return <AboutPage key="nosotros" />;
      case "eventos":
        return <EventsPage key="eventos" />;
      case "reglas":
        return <RulesPage key="reglas" />;
      case "competitivo":
        return <CompetitivePage key="competitivo" />;
      case "noticias":
        return <NewsPage key="noticias" />;
      case "noticia-detalle":
        return <NewsDetailPage key={`noticia-${routeState.articleId}`} articleId={routeState.articleId} />;
      case "aliados":
        return <AlliesPage key="aliados" />;
      case "inicio":
      default:
        return <HomePage key="inicio" />;
    }
  };

  return (
    <div className="relative min-h-screen bg-[#050506] font-sans text-white antialiased">
      {/* Accesibilidad: salto directo al contenido */}
      <a
        href="#contenido"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-4 focus-visible:z-[100] focus-visible:rounded-lg focus-visible:bg-orange-500 focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-semibold focus-visible:text-white"
      >
        Saltar al contenido
      </a>

      {/* Textura de ruido global */}
      <div aria-hidden className="noise-overlay" />

      <Navbar currentRoute={routeState.id === "noticia-detalle" ? "noticias" : routeState.id === "reglas" ? "eventos" : routeState.id} />

      <main id="contenido">
        <AnimatePresence mode="wait">
          <motion.div
            key={routeState.id === "noticia-detalle" ? `noticia-${routeState.articleId}` : routeState.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderView()}
          </motion.div>
        </AnimatePresence>
      </main>

      <Footer />

      {/* Modal de Inscripción al Torneo */}
      <TournamentRegistrationModal
        isOpen={isRegistrationOpen}
        onClose={() => {
          setIsRegistrationOpen(false);
          // Si el hash era #inscripcion, limpiamos suavemente el hash
          if (window.location.hash.toLowerCase().includes("inscripcion")) {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          }
        }}
      />
    </div>
  );
}

