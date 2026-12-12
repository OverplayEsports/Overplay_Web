import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Shield,
  Swords,
  Heart,
  Shuffle,
  Crown,
  Upload,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trophy,
  Sparkles,
  Mail,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { uploadMultipleFilesToR2 } from "../../lib/r2";
import { sendTournamentConfirmationEmail } from "../../lib/email";
import {
  MAX_UPLOAD_FILE_SIZE_BYTES,
  MAX_UPLOAD_TOTAL_SIZE_BYTES,
} from "../../utils/security";
import {
  TournamentRole,
  CompetitiveRank,
  OVERWATCH_RANKS,
  TournamentFormConfig,
  TournamentFormQuestion,
  CustomQuestionAnswer,
  DEFAULT_TOURNAMENT_FORM_CONFIG,
} from "../../types/tournament";

interface TournamentRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  tournamentName?: string;
  tournamentId?: string;
}

const ROLE_META: {
  role: TournamentRole;
  icon: typeof Shield;
  color: string;
  border: string;
}[] = [
  { role: "Tanque", icon: Shield, color: "text-blue-400", border: "border-blue-500/50" },
  { role: "DPS", icon: Swords, color: "text-red-400", border: "border-red-500/50" },
  { role: "Support", icon: Heart, color: "text-emerald-400", border: "border-emerald-500/50" },
  { role: "Todos los Roles", icon: Shuffle, color: "text-amber-400", border: "border-amber-500/50" },
];

type CustomAnswerDraft = {
  value?: string;
  roles?: TournamentRole[];
  rank?: CompetitiveRank;
  ranksByRole?: Partial<Record<"Tanque" | "DPS" | "Support", CompetitiveRank>>;
};

export function TournamentRegistrationModal({
  isOpen,
  onClose,
  tournamentName = "Overplay Tourney 4",
  tournamentId = "tourney-4",
}: TournamentRegistrationModalProps) {
  // Dynamic form config from Supabase
  const [formConfig, setFormConfig] = useState<TournamentFormConfig>(
    DEFAULT_TOURNAMENT_FORM_CONFIG
  );

  // Core Form State
  const [isCaptain, setIsCaptain] = useState<boolean>(false);
  const [battleNetId, setBattleNetId] = useState("");
  const [discordId, setDiscordId] = useState("");
  const [email, setEmail] = useState("");
  const [preferredRole, setPreferredRole] = useState<TournamentRole>("Tanque");
  const [rankTank, setRankTank] = useState<CompetitiveRank>("Platino");
  const [rankDps, setRankDps] = useState<CompetitiveRank>("Platino");
  const [rankSupport, setRankSupport] = useState<CompetitiveRank>("Platino");
  const [draftName, setDraftName] = useState("");
  const [favoriteHero, setFavoriteHero] = useState("");

  // Custom requirements answers state
  const [customAnswersMap, setCustomAnswersMap] = useState<Record<string, CustomAnswerDraft>>({});

  // Files state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [filePreviews, setFilePreviews] = useState<{ name: string; url: string; isPdf: boolean }[]>(
    []
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Status state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [submittedData, setSubmittedData] = useState<{
    id?: string;
    battleNetId: string;
    discordId: string;
    draftName: string;
    email: string;
  } | null>(null);

  // Load latest form config from Supabase whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    supabase
      .from("team_groups")
      .select("description")
      .eq("id", "config_tournament_form")
      .single()
      .then(({ data, error }) => {
        if (!alive || error || !data?.description) return;
        try {
          const parsed = JSON.parse(data.description);
          if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
            setFormConfig({
              badge: parsed.badge || DEFAULT_TOURNAMENT_FORM_CONFIG.badge,
              title: parsed.title || DEFAULT_TOURNAMENT_FORM_CONFIG.title,
              subtitle: parsed.subtitle || DEFAULT_TOURNAMENT_FORM_CONFIG.subtitle,
              submitButtonText:
                parsed.submitButtonText || DEFAULT_TOURNAMENT_FORM_CONFIG.submitButtonText,
              questions: parsed.questions,
              updatedAt: parsed.updatedAt,
            });
          }
        } catch (err) {
          console.warn("[TournamentRegistrationModal] Error parseando config_tournament_form:", err);
        }
      });
    return () => {
      alive = false;
    };
  }, [isOpen]);

  const updateCustomAnswer = (questionId: string, patch: Partial<CustomAnswerDraft>) => {
    setCustomAnswersMap((prev) => ({
      ...prev,
      [questionId]: {
        ...(prev[questionId] || {}),
        ...patch,
      },
    }));
  };

  // File handling with strict type & size validation (max 5MB/file, 15MB total)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const incomingFiles = Array.from(e.target.files);
    setErrorMessage("");

    const validFiles: File[] = [];
    let currentTotalSize = selectedFiles.reduce((acc, f) => acc + f.size, 0);

    for (const f of incomingFiles) {
      const isImg = f.type.startsWith("image/");
      const isPdf = f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
      if (!isImg && !isPdf) {
        setErrorMessage(`El archivo "${f.name}" no es una imagen o PDF válido.`);
        continue;
      }
      if (f.size > MAX_UPLOAD_FILE_SIZE_BYTES) {
        setErrorMessage(`El archivo "${f.name}" supera el límite de 5 MB por archivo.`);
        continue;
      }
      if (currentTotalSize + f.size > MAX_UPLOAD_TOTAL_SIZE_BYTES) {
        setErrorMessage("El peso total de los archivos adjuntos no puede superar los 15 MB.");
        break;
      }
      if (validFiles.length + selectedFiles.length < 5) {
        validFiles.push(f);
        currentTotalSize += f.size;
      }
    }

    const updated = [...selectedFiles, ...validFiles].slice(0, 5);
    setSelectedFiles(updated);

    const previews = updated.map((file) => ({
      name: file.name,
      url: file.type.startsWith("image/") ? URL.createObjectURL(file) : "",
      isPdf: file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
    }));
    setFilePreviews(previews);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removeFile = (index: number) => {
    const updated = selectedFiles.filter((_, i) => i !== index);
    setSelectedFiles(updated);
    const previews = updated.map((file) => ({
      name: file.name,
      url: file.type.startsWith("image/") ? URL.createObjectURL(file) : "",
      isPdf: file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
    }));
    setFilePreviews(previews);
  };

  const activeQuestions = formConfig.questions.filter((q) => q.enabled);

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    // Dynamic validation for all enabled questions
    for (const q of activeQuestions) {
      if (q.systemKey === "battleNetId" && q.required) {
        if (!battleNetId.trim()) {
          setErrorMessage(
            "Por favor ingresa tu ID de Battle.net (incluye el #, ej: Jugador#12345)."
          );
          return;
        }
        if (!battleNetId.includes("#")) {
          setErrorMessage("Tu ID de Battle.net debe incluir el '#' (ejemplo: MiNick#1234).");
          return;
        }
      } else if (q.systemKey === "discordId" && q.required && !discordId.trim()) {
        setErrorMessage("Por favor ingresa tu usuario o ID de Discord.");
        return;
      } else if (q.systemKey === "email" && q.required && (!email.trim() || !email.includes("@"))) {
        setErrorMessage(
          "Por favor ingresa un correo electrónico válido para enviarte el comprobante de inscripción."
        );
        return;
      } else if (q.systemKey === "draftName" && q.required && !draftName.trim()) {
        setErrorMessage("Por favor dinos cómo quieres que se te vea en el Draft (Tu nombre/apodo).");
        return;
      } else if (q.systemKey === "favoriteHero" && q.required && !favoriteHero.trim()) {
        setErrorMessage("Por favor escribe tu héroe favorito de Overwatch.");
        return;
      } else if (q.systemKey === "careerFiles" && q.required && selectedFiles.length === 0) {
        setErrorMessage("Por favor sube al menos un archivo o captura de tu Perfil de Carrera.");
        return;
      } else if (!q.systemKey && q.required) {
        const draft = customAnswersMap[q.id] || {};
        const needsText =
          q.type === "text" ||
          q.type === "textarea" ||
          q.type === "email" ||
          q.type === "select" ||
          q.type === "yes_no";
        if (needsText && (!draft.value || !draft.value.trim())) {
          setErrorMessage(`Por favor responde el requisito obligatorio: "${q.label}".`);
          return;
        }
        if ((q.type === "roles" || q.includeRoles) && (!draft.roles || draft.roles.length === 0)) {
          setErrorMessage(`Por favor selecciona al menos un rol en: "${q.label}".`);
          return;
        }
        if (q.type === "ranks" || q.includeRanks) {
          if (q.rankMode === "single") {
            if (!draft.rank) {
              setErrorMessage(`Por favor selecciona tu rango en: "${q.label}".`);
              return;
            }
          } else {
            const targetRoles =
              q.rankRoles && q.rankRoles.length > 0
                ? q.rankRoles
                : (["Tanque", "DPS", "Support"] as ("Tanque" | "DPS" | "Support")[]);
            const missingRole = targetRoles.find((r) => !draft.ranksByRole?.[r]);
            if (missingRole) {
              setErrorMessage(
                `Por favor selecciona el rango de ${missingRole} en: "${q.label}".`
              );
              return;
            }
          }
        }
      }
    }

    // Build structured custom answers array
    const customAnswers: CustomQuestionAnswer[] = activeQuestions
      .filter((q) => !q.systemKey)
      .map((q) => {
        const draft = customAnswersMap[q.id] || {};
        return {
          questionId: q.id,
          label: q.label,
          ...(draft.value?.trim() ? { value: draft.value.trim() } : {}),
          ...(draft.roles && draft.roles.length > 0 ? { roles: draft.roles } : {}),
          ...(draft.rank ? { rank: draft.rank } : {}),
          ...(draft.ranksByRole && Object.keys(draft.ranksByRole).length > 0
            ? { ranksByRole: draft.ranksByRole }
            : {}),
        };
      })
      .filter(
        (ans) =>
          ans.value ||
          (ans.roles && ans.roles.length > 0) ||
          ans.rank ||
          (ans.ranksByRole && Object.keys(ans.ranksByRole).length > 0)
      );

    setIsSubmitting(true);

    try {
      // 1. Upload files to Cloudflare R2
      let uploadedUrls: string[] = [];
      if (selectedFiles.length > 0) {
        setUploadProgressText(`Subiendo ${selectedFiles.length} archivo(s) a Cloudflare R2...`);
        uploadedUrls = await uploadMultipleFilesToR2(
          selectedFiles,
          "tournament-registrations",
          (current, total, name) => {
            setUploadProgressText(`Subiendo a R2 (${current}/${total}): ${name}`);
          }
        );
      }

      // 2. Save registration in Supabase
      setUploadProgressText("Registrando inscripción en Supabase...");

      const payload = {
        tournament_id: tournamentId,
        tournament_name: tournamentName,
        is_captain: isCaptain,
        battlenet_id: battleNetId.trim(),
        discord_id: discordId.trim(),
        email: email.trim().toLowerCase(),
        preferred_role: preferredRole,
        rank_tank: rankTank,
        rank_dps: rankDps,
        rank_support: rankSupport,
        draft_name: draftName.trim(),
        favorite_hero: favoriteHero.trim(),
        career_file_urls: uploadedUrls,
        status: "pending",
        admin_notes: customAnswers.length > 0 ? JSON.stringify({ customAnswers }) : "",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from("tournament_registrations")
        .insert([payload])
        .select("id")
        .single();

      if (error) {
        throw new Error(
          `Error al guardar en Supabase: ${error.message || "Verifica la tabla tournament_registrations"}`
        );
      }

      // 3. Enviar confirmación por correo al jugador y respaldo al staff
      setUploadProgressText("Enviando comprobante por correo electrónico...");
      try {
        await sendTournamentConfirmationEmail({
          id: data?.id,
          tournamentId,
          tournamentName,
          email: email.trim().toLowerCase(),
          isCaptain,
          battleNetId: battleNetId.trim(),
          discordId: discordId.trim(),
          preferredRole,
          rankTank,
          rankDps,
          rankSupport,
          draftName: draftName.trim(),
          favoriteHero: favoriteHero.trim(),
          careerFileUrls: uploadedUrls,
          customAnswers,
          status: "pending",
        });
      } catch (mailErr) {
        console.warn("Aviso al enviar correos (la inscripción se guardó correctamente):", mailErr);
      }

      setSubmittedData({
        id: data?.id,
        battleNetId: battleNetId.trim(),
        discordId: discordId.trim(),
        draftName: draftName.trim(),
        email: email.trim().toLowerCase(),
      });

      setIsSuccess(true);
    } catch (err: any) {
      console.error("Error al enviar inscripción:", err);
      setErrorMessage(
        err.message || "Ocurrió un error al procesar tu inscripción. Intenta de nuevo."
      );
    } finally {
      setIsSubmitting(false);
      setUploadProgressText("");
    }
  };

  const handleResetAndClose = () => {
    setIsSuccess(false);
    setErrorMessage("");
    setSelectedFiles([]);
    setFilePreviews([]);
    setBattleNetId("");
    setDiscordId("");
    setEmail("");
    setDraftName("");
    setFavoriteHero("");
    setCustomAnswersMap({});
    onClose();
  };

  const renderQuestionBlock = (q: TournamentFormQuestion) => {
    // 1. CAPTAIN
    if (q.systemKey === "isCaptain") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-amber-400" />
            <label className="text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
              {q.label}{" "}
              {q.badgeText && (
                <span className="text-amber-400/90 font-normal">{q.badgeText}</span>
              )}
            </label>
          </div>
          {q.description && <p className="mt-1 text-xs text-white/50">{q.description}</p>}

          <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setIsCaptain(true)}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-bold transition-all sm:text-sm sm:p-3.5 cursor-pointer ${
                isCaptain
                  ? "border-amber-500 bg-amber-500/15 text-amber-300 shadow-lg shadow-amber-500/10"
                  : "border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:text-white"
              }`}
            >
              <Crown className={`h-4 w-4 ${isCaptain ? "text-amber-400" : "text-white/40"}`} />
              <span>{q.yesLabel || "SÍ, QUIERO SER CAPITÁN"}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCaptain(false)}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-xs font-bold transition-all sm:text-sm sm:p-3.5 cursor-pointer ${
                !isCaptain
                  ? "border-orange-500 bg-orange-500/15 text-orange-300 shadow-lg shadow-orange-500/10"
                  : "border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:text-white"
              }`}
            >
              <span>{q.noLabel || "NO, SOLO JUGADOR"}</span>
            </button>
          </div>
        </div>
      );
    }

    // 2. BATTLENET
    if (q.systemKey === "battleNetId") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label} {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && <p className="mt-1 text-xs text-white/60">{q.description}</p>}
          <div className="mt-3 relative">
            <input
              type="text"
              required={q.required}
              placeholder={q.placeholder || "Ej: Jugador#12345"}
              value={battleNetId}
              onChange={(e) => setBattleNetId(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 font-mono text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>
        </div>
      );
    }

    // 3. DISCORD
    if (q.systemKey === "discordId") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label} {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && <p className="mt-1 text-xs text-white/60">{q.description}</p>}
          <div className="mt-3 relative">
            <input
              type="text"
              required={q.required}
              placeholder={q.placeholder || "Ej: mi_usuario o usuario#1234"}
              value={discordId}
              onChange={(e) => setDiscordId(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 font-mono text-sm text-indigo-200 placeholder-white/25 transition-all focus:border-indigo-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
      );
    }

    // 4. EMAIL
    if (q.systemKey === "email") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-orange-400" />
            <label className="text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
              {q.label} {q.required && <span className="text-orange-400">*</span>}
            </label>
          </div>
          {q.description && <p className="mt-1 text-xs text-white/60">{q.description}</p>}
          <div className="mt-3 relative">
            <input
              type="email"
              required={q.required}
              placeholder={q.placeholder || "ejemplo@correo.com"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 font-mono text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>
        </div>
      );
    }

    // 5. PREFERRED ROLE
    if (q.systemKey === "preferredRole") {
      const enabledRoles =
        q.roleOptions && q.roleOptions.length > 0
          ? ROLE_META.filter((m) => q.roleOptions!.includes(m.role))
          : ROLE_META;
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label} {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && <p className="mt-1 text-xs text-white/60">{q.description}</p>}
          <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {enabledRoles.map((item) => {
              const Icon = item.icon;
              const isSelected = preferredRole === item.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  onClick={() => setPreferredRole(item.role)}
                  className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border p-3.5 text-center transition-all cursor-pointer ${
                    isSelected
                      ? `bg-white/10 ${item.border} shadow-lg shadow-white/5`
                      : "border-white/10 bg-white/[0.03] text-white/60 hover:border-white/20 hover:text-white"
                  }`}
                >
                  <div
                    className={`absolute right-2.5 top-2.5 flex h-4 w-4 items-center justify-center rounded-full border ${
                      isSelected
                        ? "border-orange-500 bg-orange-500"
                        : "border-white/30 bg-transparent"
                    }`}
                  >
                    {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-white" />}
                  </div>
                  <Icon className={`h-6 w-6 ${isSelected ? item.color : "text-white/40"}`} />
                  <span className={`text-xs font-bold ${isSelected ? "text-white" : "text-white/70"}`}>
                    {item.role}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    // 6. CORE RANKS
    if (q.systemKey === "ranks") {
      const visibleRanks = OVERWATCH_RANKS.filter(
        (r) => !q.allowedRanks || q.allowedRanks.length === 0 || q.allowedRanks.includes(r.id)
      );
      const rolesToAsk =
        q.rankRoles && q.rankRoles.length > 0
          ? q.rankRoles
          : (["Tanque", "DPS", "Support"] as ("Tanque" | "DPS" | "Support")[]);

      const rankConfigMap = {
        Tanque: {
          value: rankTank,
          setter: setRankTank,
          icon: Shield,
          textColor: "text-blue-400",
          badgeCls: "bg-blue-500/10 border-blue-500/20",
          activeCls: "border-blue-500 bg-blue-500/20 text-white shadow-sm shadow-blue-500/20",
        },
        DPS: {
          value: rankDps,
          setter: setRankDps,
          icon: Swords,
          textColor: "text-red-400",
          badgeCls: "bg-red-500/10 border-red-500/20",
          activeCls: "border-red-500 bg-red-500/20 text-white shadow-sm shadow-red-500/20",
        },
        Support: {
          value: rankSupport,
          setter: setRankSupport,
          icon: Heart,
          textColor: "text-emerald-400",
          badgeCls: "bg-emerald-500/10 border-emerald-500/20",
          activeCls: "border-emerald-500 bg-emerald-500/20 text-white shadow-sm shadow-emerald-500/20",
        },
      };

      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <label className="text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
              {q.label} {q.required && <span className="text-orange-400">*</span>}
            </label>
          </div>
          {q.description && <p className="mt-1 text-xs text-white/60">{q.description}</p>}

          <div className="mt-4 space-y-4">
            {rolesToAsk.map((roleKey) => {
              const cfg = rankConfigMap[roleKey];
              const Icon = cfg.icon;
              return (
                <div key={roleKey} className="rounded-lg border border-white/5 bg-black/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className={`flex items-center gap-1.5 text-xs font-bold ${cfg.textColor}`}>
                      <Icon className="h-3.5 w-3.5" /> ¿Qué rango eres en {roleKey.toUpperCase()}?
                    </span>
                    <span
                      className={`text-xs font-semibold text-white/80 border px-2 py-0.5 rounded ${cfg.badgeCls}`}
                    >
                      {cfg.value}
                    </span>
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1 sm:gap-1.5">
                    {visibleRanks.map((rank) => (
                      <button
                        key={`${roleKey}-${rank.id}`}
                        type="button"
                        onClick={() => cfg.setter(rank.id)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] sm:px-2.5 sm:py-1.5 sm:text-xs font-medium transition-all cursor-pointer ${
                          cfg.value === rank.id
                            ? cfg.activeCls
                            : "border-white/10 bg-white/5 text-white/60 hover:border-white/20 hover:text-white"
                        }`}
                      >
                        {rank.image ? (
                          <img
                            src={rank.image}
                            alt={rank.name}
                            className="h-3.5 w-3.5 sm:h-4 sm:w-4 object-contain"
                          />
                        ) : null}
                        <span>{rank.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // 7. CAREER FILES
    if (q.systemKey === "careerFiles") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-orange-400" />
            <label className="text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
              {q.label} {q.required && <span className="text-orange-400">*</span>}
            </label>
          </div>
          {q.description && (
            <p className="mt-1 text-xs text-white/60 leading-relaxed">{q.description}</p>
          )}

          <div className="mt-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,application/pdf"
              onChange={handleFileChange}
              className="hidden"
              id="career-file-input"
            />

            <label
              htmlFor="career-file-input"
              className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-white/15 bg-black/30 p-5 text-center transition-all hover:border-orange-500/50 hover:bg-orange-500/[0.02]"
            >
              <Upload className="h-7 w-7 text-orange-400/80 mb-2" />
              <span className="text-xs font-bold text-white sm:text-sm">
                Haz clic aquí para seleccionar capturas o PDF
              </span>
              <span className="mt-1 text-[11px] text-white/40">
                PNG, JPG, WEBP o PDF (Máximo 5 archivos) • Se guardarán en Cloudflare R2
              </span>
            </label>

            {filePreviews.length > 0 && (
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2">
                {filePreviews.map((preview, i) => (
                  <div
                    key={i}
                    className="group relative overflow-hidden rounded-lg border border-white/10 bg-black/40 p-1.5"
                  >
                    {preview.isPdf ? (
                      <div className="flex h-20 w-full flex-col items-center justify-center rounded bg-red-950/30 text-red-400">
                        <FileText className="h-6 w-6" />
                        <span className="mt-1 max-w-[90%] truncate text-[10px] text-white/70">
                          {preview.name}
                        </span>
                      </div>
                    ) : (
                      <div className="relative h-20 w-full overflow-hidden rounded">
                        <img
                          src={preview.url}
                          alt={preview.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => removeFile(i)}
                      className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white opacity-90 transition-opacity hover:opacity-100"
                      title="Eliminar archivo"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    // 8. DRAFT NAME
    if (q.systemKey === "draftName") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label} {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && <p className="mt-1 text-xs text-white/50">{q.description}</p>}
          <input
            type="text"
            required={q.required}
            placeholder={q.placeholder || "Ej: KillerWolf"}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            className="mt-2.5 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
      );
    }

    // 9. FAVORITE HERO
    if (q.systemKey === "favoriteHero") {
      return (
        <div key={q.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-4.5 sm:p-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label} {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && <p className="mt-1 text-xs text-white/50">{q.description}</p>}
          <input
            type="text"
            required={q.required}
            placeholder={q.placeholder || "Ej: Reinhardt, Ana, Tracer..."}
            value={favoriteHero}
            onChange={(e) => setFavoriteHero(e.target.value)}
            className="mt-2.5 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
      );
    }

    // CUSTOM REQUIREMENT / EXTRA QUESTION
    const draft = customAnswersMap[q.id] || {};
    const showRoles = q.type === "roles" || q.includeRoles;
    const showRanks = q.type === "ranks" || q.includeRanks;
    const enabledRoles =
      q.roleOptions && q.roleOptions.length > 0
        ? ROLE_META.filter((m) => q.roleOptions!.includes(m.role))
        : ROLE_META.slice(0, 3);
    const visibleRanks = OVERWATCH_RANKS.filter(
      (r) => !q.allowedRanks || q.allowedRanks.length === 0 || q.allowedRanks.includes(r.id)
    );
    const rankRoles =
      q.rankRoles && q.rankRoles.length > 0
        ? q.rankRoles
        : (["Tanque", "DPS", "Support"] as ("Tanque" | "DPS" | "Support")[]);

    const toggleCustomRole = (role: TournamentRole) => {
      const current = draft.roles || [];
      if (q.allowMultipleRoles) {
        const exists = current.includes(role);
        updateCustomAnswer(q.id, {
          roles: exists ? current.filter((r) => r !== role) : [...current, role],
        });
      } else {
        updateCustomAnswer(q.id, { roles: [role] });
      }
    };

    return (
      <div
        key={q.id}
        className="rounded-xl border border-amber-500/20 bg-white/[0.02] p-4.5 sm:p-5 space-y-3"
      >
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-white/90 sm:text-sm">
            {q.label}{" "}
            {q.badgeText && (
              <span className="text-amber-400/90 font-normal normal-case">{q.badgeText}</span>
            )}{" "}
            {q.required && <span className="text-orange-400">*</span>}
          </label>
          {q.description && (
            <p className="mt-1 text-xs text-white/60 leading-relaxed">{q.description}</p>
          )}
        </div>

        {(q.type === "text" || q.type === "email") && (
          <input
            type={q.type}
            required={q.required}
            placeholder={q.placeholder || "Escribe tu respuesta..."}
            value={draft.value || ""}
            onChange={(e) => updateCustomAnswer(q.id, { value: e.target.value })}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        )}

        {q.type === "textarea" && (
          <textarea
            rows={3}
            required={q.required}
            placeholder={q.placeholder || "Escribe tu respuesta..."}
            value={draft.value || ""}
            onChange={(e) => updateCustomAnswer(q.id, { value: e.target.value })}
            className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder-white/25 transition-all focus:border-orange-500 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        )}

        {q.type === "yes_no" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[q.yesLabel || "SÍ", q.noLabel || "NO"].map((optLabel, idx) => {
              const isSelected = draft.value === optLabel;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => updateCustomAnswer(q.id, { value: optLabel })}
                  className={`rounded-xl border p-3 text-xs font-bold transition-all sm:text-sm cursor-pointer ${
                    isSelected
                      ? idx === 0
                        ? "border-amber-500 bg-amber-500/15 text-amber-300"
                        : "border-orange-500 bg-orange-500/15 text-orange-300"
                      : "border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:text-white"
                  }`}
                >
                  {optLabel}
                </button>
              );
            })}
          </div>
        )}

        {q.type === "select" && (
          <div className="flex flex-wrap gap-2">
            {(q.options || []).map((opt, idx) => {
              const isSelected = draft.value === opt;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => updateCustomAnswer(q.id, { value: opt })}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-all cursor-pointer ${
                    isSelected
                      ? "border-orange-500 bg-orange-500/20 text-white"
                      : "border-white/10 bg-white/5 text-white/70 hover:border-white/25 hover:text-white"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        {showRoles && enabledRoles.length > 0 && (
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50 block">
              {q.allowMultipleRoles
                ? "Selecciona los roles aplicables:"
                : "Selecciona tu rol:"}
            </span>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {enabledRoles.map((item) => {
                const Icon = item.icon;
                const isSelected = (draft.roles || []).includes(item.role);
                return (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => toggleCustomRole(item.role)}
                    className={`relative flex flex-col items-center justify-center gap-1.5 rounded-xl border p-3 text-center transition-all cursor-pointer ${
                      isSelected
                        ? `bg-white/10 ${item.border} shadow-lg shadow-white/5`
                        : "border-white/10 bg-white/[0.03] text-white/60 hover:border-white/20 hover:text-white"
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${isSelected ? item.color : "text-white/40"}`} />
                    <span className={`text-xs font-bold ${isSelected ? "text-white" : "text-white/70"}`}>
                      {item.role}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showRanks && (
          <div className="space-y-3">
            {q.rankMode === "single" ? (
              <div className="rounded-lg border border-white/5 bg-black/30 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
                    <Trophy className="h-3.5 w-3.5" /> Selecciona tu rango
                  </span>
                  {draft.rank && (
                    <span className="text-xs font-semibold text-white/80 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">
                      {draft.rank}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleRanks.map((rank) => (
                    <button
                      key={`${q.id}-${rank.id}`}
                      type="button"
                      onClick={() => updateCustomAnswer(q.id, { rank: rank.id })}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] sm:px-2.5 sm:py-1.5 sm:text-xs font-medium transition-all cursor-pointer ${
                        draft.rank === rank.id
                          ? "border-amber-500 bg-amber-500/20 text-white"
                          : "border-white/10 bg-white/5 text-white/60 hover:border-white/20 hover:text-white"
                      }`}
                    >
                      {rank.image && (
                        <img src={rank.image} alt={rank.name} className="h-3.5 w-3.5 object-contain" />
                      )}
                      <span>{rank.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              rankRoles.map((roleKey) => {
                const currentVal = draft.ranksByRole?.[roleKey];
                const colorClass =
                  roleKey === "Tanque"
                    ? "text-blue-400"
                    : roleKey === "DPS"
                    ? "text-red-400"
                    : "text-emerald-400";
                const activeCls =
                  roleKey === "Tanque"
                    ? "border-blue-500 bg-blue-500/20 text-white"
                    : roleKey === "DPS"
                    ? "border-red-500 bg-red-500/20 text-white"
                    : "border-emerald-500 bg-emerald-500/20 text-white";

                return (
                  <div key={roleKey} className="rounded-lg border border-white/5 bg-black/30 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`text-xs font-bold ${colorClass}`}>
                        Rango en {roleKey.toUpperCase()}
                      </span>
                      {currentVal && (
                        <span className="text-xs font-semibold text-white/80 bg-white/10 px-2 py-0.5 rounded">
                          {currentVal}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {visibleRanks.map((rank) => (
                        <button
                          key={`${q.id}-${roleKey}-${rank.id}`}
                          type="button"
                          onClick={() =>
                            updateCustomAnswer(q.id, {
                              ranksByRole: {
                                ...(draft.ranksByRole || {}),
                                [roleKey]: rank.id,
                              },
                            })
                          }
                          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] sm:px-2.5 sm:py-1.5 sm:text-xs font-medium transition-all cursor-pointer ${
                            currentVal === rank.id
                              ? activeCls
                              : "border-white/10 bg-white/5 text-white/60 hover:border-white/20 hover:text-white"
                          }`}
                        >
                          {rank.image && (
                            <img
                              src={rank.image}
                              alt={rank.name}
                              className="h-3.5 w-3.5 object-contain"
                            />
                          )}
                          <span>{rank.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {q.includeTextInput && (
          <div>
            {q.textInputLabel && (
              <span className="text-[11px] font-semibold text-white/60 block mb-1">
                {q.textInputLabel}
              </span>
            )}
            <input
              type="text"
              placeholder={q.textInputPlaceholder || "Escribe aquí..."}
              value={draft.value || ""}
              onChange={(e) => updateCustomAnswer(q.id, { value: e.target.value })}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder-white/25 focus:border-orange-500 focus:outline-none"
            />
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto overflow-x-hidden p-3 sm:p-6 md:p-8">
        {/* Backdrop con Blur */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleResetAndClose}
          className="fixed inset-0 bg-[#050508]/85 backdrop-blur-md"
        />

        {/* Modal Container */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 16 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="relative my-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#0a0a0f] shadow-2xl shadow-orange-500/10"
        >
          {/* Barra Superior Neón */}
          <div className="h-1.5 w-full bg-gradient-to-r from-orange-500 via-amber-400 to-violet-500" />

          {/* Botón Cerrar */}
          <button
            onClick={handleResetAndClose}
            className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="h-5 w-5" />
          </button>

          {isSuccess ? (
            /* Pantalla de Éxito */
            <div className="p-8 sm:p-12 text-center">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                <CheckCircle2 className="h-10 w-10 animate-bounce" />
              </div>

              <span className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" /> ¡Inscripción Enviada con Éxito!
              </span>

              <h2 className="mt-4 text-2xl font-black text-white sm:text-3xl">
                ¡Bienvenido a <span className="text-orange-400">{tournamentName}</span>!
              </h2>

              <p className="mx-auto mt-3 max-w-lg text-sm text-white/70 sm:text-base">
                Tu solicitud ha sido guardada con éxito. Hemos enviado una copia de respaldo a tu
                correo electrónico registrado y a nuestro equipo de moderación.
              </p>

              {submittedData && (
                <div className="mx-auto mt-6 max-w-md rounded-xl border border-white/10 bg-white/[0.03] p-4 text-left text-xs sm:text-sm">
                  <div className="flex justify-between border-b border-white/5 pb-2">
                    <span className="text-white/50">Nombre en Draft:</span>
                    <span className="font-semibold text-orange-300">{submittedData.draftName}</span>
                  </div>
                  <div className="flex justify-between border-b border-white/5 py-2">
                    <span className="text-white/50">Battle.net ID:</span>
                    <span className="font-mono text-white/90">{submittedData.battleNetId}</span>
                  </div>
                  <div className="flex justify-between border-b border-white/5 py-2">
                    <span className="text-white/50">Discord:</span>
                    <span className="font-mono text-indigo-300">{submittedData.discordId}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-white/50">Correo de Respaldo:</span>
                    <span className="font-mono text-emerald-300">{submittedData.email}</span>
                  </div>
                </div>
              )}

              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-8 py-3 text-sm font-bold text-white shadow-lg shadow-orange-500/20 transition-all hover:scale-105 hover:from-orange-600 hover:to-amber-600 cursor-pointer"
                >
                  Entendido y Volver
                </button>
              </div>
            </div>
          ) : (
            /* Formulario Dinámico Completo */
            <form onSubmit={handleSubmit} className="max-h-[88vh] overflow-y-auto p-4 sm:p-6 md:p-8">
              {/* Cabecera */}
              <div className="border-b border-white/10 pb-5 pr-8">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-orange-400 animate-ping" />
                  <span className="text-xs font-bold uppercase tracking-widest text-orange-400">
                    {formConfig.badge}
                  </span>
                </div>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-white sm:text-3xl">
                  {formConfig.title}
                </h2>
                <p className="mt-1.5 text-xs sm:text-sm text-white/60">{formConfig.subtitle}</p>
              </div>

              {/* Mensaje de Error */}
              {errorMessage && (
                <div className="mt-5 flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs sm:text-sm text-red-200">
                  <AlertCircle className="h-5 w-5 shrink-0 text-red-400" />
                  <div>
                    <strong className="font-bold text-red-300">Atención: </strong>
                    {errorMessage}
                  </div>
                </div>
              )}

              <div className="mt-6 space-y-6">
                {activeQuestions.map((q) => renderQuestionBlock(q))}
              </div>

              {/* Botón de Enviar */}
              <div className="mt-8 border-t border-white/10 pt-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="text-xs text-white/50">
                  {uploadProgressText ? (
                    <span className="flex items-center gap-2 text-amber-300 font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {uploadProgressText}
                    </span>
                  ) : (
                    <span>* Todos los campos marcados son obligatorios.</span>
                  )}
                </div>

                <div className="flex w-full sm:w-auto items-center gap-3">
                  <button
                    type="button"
                    onClick={handleResetAndClose}
                    disabled={isSubmitting}
                    className="w-1/2 sm:w-auto rounded-xl border border-white/10 px-5 py-3 text-xs font-semibold text-white/70 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-1/2 sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 via-amber-500 to-orange-600 px-7 py-3 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-orange-500/25 transition-all hover:scale-105 hover:from-orange-600 hover:to-amber-600 disabled:opacity-50 disabled:scale-100 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Enviando...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>{formConfig.submitButtonText}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
