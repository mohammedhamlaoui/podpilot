import { useImperativeHandle } from "react";
import { firstListingIssue, listingIssue, splitTagDraft, joinTagDraft, isRedbubbleCopyLink } from "../utils/listingValidation";
import ListingBatchDialog from "./ListingBatchDialog";
import { EditorDoctor, useDesignDoctor } from "./DesignDoctor";
import { retryRateLimitedRequest, retryRateLimitedUpload } from "../utils/retryRateLimitedUpload";
import { confirmDesignRemoval } from "./confirmDesignRemoval";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDropzone } from "react-dropzone";
import { batchDeleteDesigns, batchUpdateDesigns, checkCopyrightRisk, checkTrademarkForDesign, copyDesignsToMarketplace, createDesign, generateDraftListingContent, generateListingContent, updateDesign, uploadDesignImage, uploadStandaloneImages, logFailingRequest } from "../api/client";
import { createImagePreviewDataUrl } from "../utils/imagePreview";
import { clearCachedDesignImages } from "../utils/imageCache";
import { deleteDesignBatch } from "../utils/designDeleteBatch";
import { validateAiListingQuality } from "../utils/aiListingQuality";
import { AI_CREDITS_REQUIRED_MESSAGE, getApiErrorMessage, isAiCreditsError } from "../utils/aiCredits";
import { PREMIUM_LOCK_MESSAGE } from "../lib/subscriptionAccess";
import AiCreditsRequiredToast from "./AiCreditsRequiredToast";
import CachedThumbnail from "./CachedThumbnail";
import DeleteProgressModal from "./DeleteProgressModal";
import Icon from "./Icon";
import CreateImageDropzone from "./CreateImageDropzone";
import CopyrightRiskModal from "./CopyrightRiskModal";
import { LoadingButton, ProgressLoader, SavingOverlay, TableSkeleton } from "./LoadingComponents";
import TrademarkModal from "./TrademarkModal";
import TrademarkReview from "./TrademarkReview";
import { isLocalId } from "../utils/draftHelper";
import { IconShieldSearch } from "@tabler/icons-react";
import { ShieldCheck, Info } from "lucide-react";

const EMPTY_FORM = {
  filename: "",
  title: "",
  description: "",
  main_tag: "",
  supporting_tags: "",
  copy_link: "",
  sticker_color: "",
  stickers_color_enabled: "Off"
};

const ACCEPTED_REPLACEMENT_TYPES = new Set(["image/png", "image/jpeg"]);
const ACCEPTED_REPLACEMENT_EXTENSIONS = /\.(png|jpe?g)$/i;
const MAX_CREATE_DESIGNS = 100;
const MAX_CREATE_DESIGNS_MESSAGE = `Maximum ${MAX_CREATE_DESIGNS} designs per session.`;

function makeTempDraftId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `temp_${crypto.randomUUID()}`;
  }
  return `temp_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function isAcceptedReplacementImage(file) {
  return Boolean(file && (ACCEPTED_REPLACEMENT_TYPES.has(file.type) || ACCEPTED_REPLACEMENT_EXTENSIONS.test(file.name || "")));
}

function stripExtension(fileName) {
  return String(fileName ?? "").replace(/\.[^/.]+$/, "");
}

function normalizeName(fileName) {
  return stripExtension(fileName).trim().toLowerCase();
}

function makeDesignId(filename) {
  return `${filename || "manual-design"}-${Date.now()}`;
}

function findImageForDesign(design, uploadedImages) {
  const targetFull = String(design.filename ?? "").trim().toLowerCase();
  const targetBase = normalizeName(design.filename);

  return uploadedImages.find((image) => {
    const imageFull = String(image.name ?? "").trim().toLowerCase();
    const imageBase = normalizeName(image.name);
    return imageFull === targetFull || imageBase === targetBase;
  });
}

function tagList(design) {
  return [design.main_tag, ...String(design.supporting_tags || "").split(",")]
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve("");
      return { deletedIds: [id], failedIds: [] };
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read image."));
    reader.readAsDataURL(file);
  });
}

function formatToday() {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date());
}

function cleanWords(fileName) {
  const baseName = stripExtension(fileName || "");
  const words = baseName
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9 ]+/g, " ")
    .split(" ")
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);

  if (words.length === 0) {
    return ["design"];
  }

  return words;
}

function titleFromWords(words) {
  return words
    .map((word) => (word.length <= 2 ? word.toUpperCase() : `${word.charAt(0).toUpperCase()}${word.slice(1)}`))
    .join(" ");
}

function makeCreateDraft(image) {
  return {
    title: "",
    tags: "",
    copy_link: "",
    description: "",
    sticker_color: "#000000",
    stickers_color_enabled: "Off"
  };
}

function validHexColor(value, fallback = "#000000") {
  const color = String(value || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : fallback;
}

function normalizeHexTyping(value) {
  const raw = String(value || "").trim().replace(/[^0-9a-fA-F#]/g, "");
  const withHash = raw.startsWith("#") ? raw : `#${raw}`;
  return withHash.slice(0, 7).toUpperCase();
}

function findSavedFile(file, response) {
  const files = Array.isArray(response?.files) ? response.files : [];
  return files.find((savedFile) => savedFile.original_name === file.name) || {};
}

function designSearchText(design) {
  return [
    design?.filename,
    design?.title,
    design?.description,
    design?.main_tag,
    design?.primary_tag,
    design?.supporting_tags,
  ].join(" ").toLowerCase();
}

function designMatchesQuery(design, value) {
  const needle = String(value || "").trim().toLowerCase();
  return !needle || designSearchText(design).includes(needle);
}

function stableDesignId(design) {
  return String(design?.id || design?.design_id || "").trim();
}

export default function DesignManager({
  designs,
  uploadedImages,
  onDesignsChange,
  onImportClick,
  onUploadImagesClick,
  onImagesUploaded,
  onRefreshFromBackend,
  onDesignsCopied,
  editorMode = false,
  editorKind = "",
  selectedDesignIndex = 0,
  selectedDesignId = "",
  onSelectedDesignIndexChange,
  onSelectedDesignIdChange,
  onEditorOpen,
  onBackToDesigns,
  onEditorUnavailable,
  saveBeforeLeaveRef,
  onUnsavedChangesChange,
  unsavedResetToken = 0,
  designsLoaded = false,
  autoOpenCreate = false,
  createSignal = 0,
  userId = "",
  isLoading = false,
  isWorkspaceLocked = false,
  onLockedAction
}) {
  const [query, setQuery] = useState("");
  const [filterNotice, setFilterNotice] = useState("");
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const doctor = useDesignDoctor(userId, "redbubble");
  const [editingId, setEditingId] = useState(null);
  const [editorTab, setEditorTab] = useState("Info");
  const [form, setForm] = useState(EMPTY_FORM);
  const [createImageIds, setCreateImageIds] = useState([]);
  const [sessionImages, setSessionImages] = useState([]); // images uploaded in this Add New session
  const [activeCreateIndex, setActiveCreateIndex] = useState(0);
  const [createDrafts, setCreateDrafts] = useState({});
  const [createError, setCreateError] = useState("");
  const [createUploadError, setCreateUploadError] = useState("");
  const [isCreateUploading, setIsCreateUploading] = useState(false);
  const [openActionId, setOpenActionId] = useState(null);
  const [openCreateMenu, setOpenCreateMenu] = useState(null);
  const [copiedStickerConfig, setCopiedStickerConfig] = useState(null);
  const [openEditMenu, setOpenEditMenu] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null); // { type: 'one' | 'many', id?, count?, name? }
  const [confirmCopy, setConfirmCopy] = useState(null); // { count }
  const [isDeleting, setIsDeleting] = useState(false);
  const [isCopyingSelected, setIsCopyingSelected] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState(null);
  const [isSavingDesign, setIsSavingDesign] = useState(false);
  const [isSavingAllCopyLinks, setIsSavingAllCopyLinks] = useState(false);
  const [isSavingCreated, setIsSavingCreated] = useState(false);
  const [isDeletingMany, setIsDeletingMany] = useState(false);
  const [isPastingAll, setIsPastingAll] = useState(false);
  const deleteCancelRequestedRef = useRef(false);
  const deleteAutoCloseTimerRef = useRef(null);

  // Custom toast notification state
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useImperativeHandle(saveBeforeLeaveRef, () => () =>
    !isSavingDesign && !isSavingAllCopyLinks && !isSavingCreated && (editingId === "new" ? saveCreatedDesigns(null, false) : saveDesign(null, false))
  );

  const originalForm = useRef(null);

  function markDirty() {
    setHasUnsavedChanges(true);
    onUnsavedChangesChange?.(true);
  }

  function markClean() {
    setHasUnsavedChanges(false);
    onUnsavedChangesChange?.(false);
  }

  const lastReset = useRef(unsavedResetToken);
  useEffect(() => {
    if (lastReset.current === unsavedResetToken) return;
    lastReset.current = unsavedResetToken;
    cancelEdit(true, false);
    setCreateDrafts({});
    setCreateImageIds([]);
    setSessionImages([]);
  }, [unsavedResetToken]);

  function handleLockedAction() {
    setCreateError(PREMIUM_LOCK_MESSAGE);
    setAiError(PREMIUM_LOCK_MESSAGE);
    setRiskError(PREMIUM_LOCK_MESSAGE);
    setTrademarkError(PREMIUM_LOCK_MESSAGE);
    if (typeof onLockedAction === "function") onLockedAction();
  }

  function requireUnlocked() {
    if (!isWorkspaceLocked) return true;
    handleLockedAction();
    return false;
  }

  useEffect(() => {
    return () => {
      if (deleteAutoCloseTimerRef.current) clearTimeout(deleteAutoCloseTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Image replacement states
  const [pendingReplacementFile, setPendingReplacementFile] = useState(null);
  const [replacementPreviewUrl, setReplacementPreviewUrl] = useState("");
  const [isPreviewCleared, setIsPreviewCleared] = useState(false);
  const [imageReplacementError, setImageReplacementError] = useState("");
  const replacementInputRef = useRef(null);
  const replacementPreviewUrlRef = useRef("");
  const localDraftPreviewUrlsRef = useRef(new Set());

  const [createImageReplacements, setCreateImageReplacements] = useState({});
  const [clearedCreateImageIds, setClearedCreateImageIds] = useState(new Set());
  const createReplacementInputRef = useRef(null);

  // AI Listing generation states
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [aiError, setAiError] = useState("");
  const [aiTarget, setAiTarget] = useState("create");
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [aiRetrySeconds, setAiRetrySeconds] = useState(0);
  const [generatingAllIndex, setGeneratingAllIndex] = useState(0);
  const [saveProgress, setSaveProgress] = useState(null);
  const stopCreateRef = useRef(false);
  const [generatingAllTotal, setGeneratingAllTotal] = useState(0);
  const [generatingAllError, setGeneratingAllError] = useState("");
  const stopGeneratingAllRef = useRef(false);
  const activeCreateAiDesignIdRef = useRef("");
  const activeEditAiDesignIdRef = useRef("");
  const knownDesignIdsRef = useRef(new Set());
  const [showBatchProgressModal, setShowBatchProgressModal] = useState(false);
  const [batchItems, setBatchItems] = useState([]);

  const [trademarkModalOpen, setTrademarkModalOpen] = useState(false);
  const [trademarkLoading, setTrademarkLoading] = useState(false);
  const [trademarkError, setTrademarkError] = useState("");
  const [trademarkResults, setTrademarkResults] = useState([]);
  const [trademarkPhrase, setTrademarkPhrase] = useState("");
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskLoading, setRiskLoading] = useState(false);
  const [riskError, setRiskError] = useState("");
  const [riskResult, setRiskResult] = useState(null);

  useEffect(() => () => {
    if (replacementPreviewUrlRef.current) {
      URL.revokeObjectURL(replacementPreviewUrlRef.current);
    }
    localDraftPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    localDraftPreviewUrlsRef.current.clear();
    Object.values(createImageReplacements).forEach((rep) => {
      if (rep.previewUrl) URL.revokeObjectURL(rep.previewUrl);
    });
  }, []);

  function getLocalDraftPreviewUrl(design) {
    return design?.imagePreviewUrl || design?.previewUrl || "";
  }

  function getLocalDraftFile(design) {
    return design?.imageFile || design?.file || null;
  }

  function revokeLocalDraftPreview(design) {
    const previewUrl = getLocalDraftPreviewUrl(design);
    if (previewUrl && localDraftPreviewUrlsRef.current.has(previewUrl)) {
      URL.revokeObjectURL(previewUrl);
      localDraftPreviewUrlsRef.current.delete(previewUrl);
    }
  }

  function replacePreviewUrl(nextUrl = "") {
    if (replacementPreviewUrlRef.current) {
      URL.revokeObjectURL(replacementPreviewUrlRef.current);
    }
    replacementPreviewUrlRef.current = nextUrl;
    setReplacementPreviewUrl(nextUrl);
  }

  function resetImageReplacementState() {
    replacePreviewUrl("");
    setPendingReplacementFile(null);
    setIsPreviewCleared(false);
    setImageReplacementError("");
  }

  function clearPreview() {
    if (!requireUnlocked()) return;
    markDirty();
    const currentDesign = designs.find((design) => design.id === editingId);
    if (currentDesign && isLocalId(currentDesign.id)) {
      revokeLocalDraftPreview(currentDesign);
      onDesignsChange((current) => current.map((design) => (
        design.id === currentDesign.id
          ? { ...design, imageFile: null, imagePreviewUrl: "", file: null, previewUrl: "", image_url: "", thumbnail_url: "" }
          : design
      )));
      setReplacementPreviewUrl("");
      replacementPreviewUrlRef.current = "";
    } else {
      replacePreviewUrl("");
    }
    setPendingReplacementFile(null);
    setIsPreviewCleared(true);
    setImageReplacementError("");
  }

  function handleReplacementFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    markDirty();
    if (!isAcceptedReplacementImage(file)) {
      setImageReplacementError("Unsupported file type. Please upload PNG or JPEG designs only.");
      return;
    }
    const currentDesign = designs.find((design) => design.id === editingId);
    if (currentDesign && isLocalId(currentDesign.id)) {
      const previewUrl = URL.createObjectURL(file);
      localDraftPreviewUrlsRef.current.add(previewUrl);
      revokeLocalDraftPreview(currentDesign);
      setPendingReplacementFile(file);
      setReplacementPreviewUrl("");
      replacementPreviewUrlRef.current = "";
      setIsPreviewCleared(false);
      setImageReplacementError("");
      onDesignsChange((current) => current.map((design) => (
        design.id === currentDesign.id
          ? { ...design, imageFile: file, imagePreviewUrl: previewUrl, file, previewUrl, filename: file.name }
          : design
      )));
      return;
    }
    setPendingReplacementFile(file);
    replacePreviewUrl(URL.createObjectURL(file));
    setIsPreviewCleared(false);
    setImageReplacementError("");
  }

  function clearCreatePreview(imageId) {
    if (!requireUnlocked()) return;
    markDirty();
    setClearedCreateImageIds((current) => {
      const next = new Set(current);
      next.add(imageId);
      return next;
    });
    setCreateImageReplacements((current) => {
      const next = { ...current };
      if (next[imageId]) {
        if (next[imageId].previewUrl) {
          URL.revokeObjectURL(next[imageId].previewUrl);
        }
        delete next[imageId];
      }
      return next;
    });
  }

  function handleCreateReplacementFileChange(event) {
    if (!requireUnlocked()) return;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    markDirty();
    if (!isAcceptedReplacementImage(file)) {
      setCreateError("Unsupported file type. Please upload PNG or JPEG designs only.");
      return;
    }
    if (!activeCreateImage) return;
    const imageId = activeCreateImage.id;
    const previewUrl = URL.createObjectURL(file);
    setCreateImageReplacements((current) => {
      const next = { ...current };
      if (next[imageId] && next[imageId].previewUrl) {
        URL.revokeObjectURL(next[imageId].previewUrl);
      }
      next[imageId] = { file, previewUrl };
      return next;
    });
    setClearedCreateImageIds((current) => {
      const next = new Set(current);
      next.delete(imageId);
      return next;
    });
    setCreateError("");
  }

  function showToast(msg, type = "success", options = {}) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, type });
    if (!options.persist) {
      toastTimerRef.current = setTimeout(() => setToast(null), 3000);
    }
  }

  function showAiCreditsRequiredToast() {
    showToast(
      <AiCreditsRequiredToast onDismiss={() => setToast(null)} />,
      "error",
      { persist: true },
    );
  }

  function handleAiGenerationFailure(error) {
    if (isAiCreditsError(error)) {
      showAiCreditsRequiredToast();
      return AI_CREDITS_REQUIRED_MESSAGE;
    }
    const msg = getApiErrorMessage(error, "AI generation failed.");
    showToast(msg, "error");
    return msg;
  }

  function buildTrademarkPayloadFromDesign(design, overrideForm = null) {
    const source = overrideForm || design || {};
    return {
      title: source.title || "",
      primary_tag: source.primary_tag || source.main_tag || "",
      main_tag: source.main_tag || source.primary_tag || "",
      supporting_tags: source.supporting_tags || "",
      description: source.description || "",
    };
  }

  function titleForTrademarkModal(results) {
    const termsWithMatches = (results || [])
      .flatMap((result) => result.matches || [])
      .map((match) => match.term || match.matched_term)
      .filter(Boolean);
    if (termsWithMatches.length > 0) return termsWithMatches[0];
    return (results || []).flatMap((result) => result.checked_terms || []).filter(Boolean)[0] || "";
  }

  function trademarkHitTerms() {
    const byTerm = new Map();
    trademarkResults.forEach((result) => {
      (result.matches || []).forEach((match) => {
        [match.term, match.matched_term].filter(Boolean).forEach((term) => {
          const key = String(term).toLowerCase();
          const tone = trademarkTone(match);
          const previous = byTerm.get(key);
          if (!previous || toneRank(tone) < toneRank(previous.tone)) {
            byTerm.set(key, { term: key, tone });
          }
        });
      });
    });
    return [...byTerm.values()];
  }

  function trademarkTone(match) {
    const status = String(match?.status || "").toLowerCase();
    if (status.includes("live")) return "live";
    if (status.includes("dead")) return "dead";
    return "review";
  }

  function toneRank(tone) {
    if (tone === "live") return 0;
    if (tone === "review") return 1;
    return 2;
  }

  async function runTrademarkChecks(items) {
    if (!requireUnlocked()) return;
    if (trademarkLoading) return;
    setOpenEditMenu(null);
    setTrademarkError("");
    setTrademarkResults([]);
    setTrademarkPhrase("");
    setTrademarkLoading(true);

    try {
      const settled = await Promise.allSettled(
        items.map(async (item) => {
          const data = await checkTrademarkForDesign(item.payload);
          return { ...data, designLabel: item.label, designId: item.designId, listing: item.payload };
        })
      );
      const nextResults = settled.map((entry, index) => {
        if (entry.status === "fulfilled") return entry.value;
        const detail = entry.reason?.response?.data?.detail;
        return {
          designLabel: items[index]?.label,
          matches: [],
          checked_terms: [],
          failed_terms: [{
            term: items[index]?.label || "design",
            error: typeof detail === "string" ? detail : entry.reason?.message || "Trademark check failed.",
          }],
          errors: [],
        };
      });
      setTrademarkResults(nextResults);
      setTrademarkPhrase(titleForTrademarkModal(nextResults));
      setTrademarkModalOpen(!nextResults.some((result) => result.matches?.length));
    } catch (error) {
      const detail = error.response?.data?.detail;
      const finalMsg = typeof detail === "string" ? detail : error.message || "Trademark check failed.";
      setTrademarkError(finalMsg);
      showToast(finalMsg, "error");
    } finally {
      setTrademarkLoading(false);
    }
  }

  function handleTrademarkCurrent() {
    const current = editingDesign || {};
    runTrademarkChecks([{
      label: form.title || current.title || current.filename || "Current design",
      designId: editingId,
      payload: buildTrademarkPayloadFromDesign(current, form),
    }]);
  }

  function handleTrademarkAll() {
    const list = (filteredDesigns.length > 0 ? filteredDesigns : designs).filter(Boolean);
    runTrademarkChecks(list.map((design) => {
      const isActive = design.id === editingId;
      return {
        label: isActive ? (form.title || design.title || design.filename) : (design.title || design.filename || "Design"),
        designId: design.id,
        payload: buildTrademarkPayloadFromDesign(design, isActive ? form : null),
      };
    }));
  }

  function closeRiskModal() {
    if (riskLoading) return;
    setRiskModalOpen(false);
  }

  async function runRiskCheck(payload) {
    if (riskLoading) return;
    setOpenCreateMenu(null);
    setOpenEditMenu(null);
    setRiskError("");
    setRiskResult(null);
    setRiskLoading(true);

    try {
      const result = await checkCopyrightRisk({
        ...payload,
        detected_trademark_terms: trademarkHitTerms().map((hit) => hit.term),
      });
      setRiskResult(result);
      setRiskModalOpen(true);
    } catch (error) {
      if (isAiCreditsError(error)) {
        setRiskError(AI_CREDITS_REQUIRED_MESSAGE);
        showAiCreditsRequiredToast();
        return;
      }
      const finalMsg = getApiErrorMessage(error, "AI risk check failed.");
      setRiskError(finalMsg);
      showToast(finalMsg, "error");
    } finally {
      setRiskLoading(false);
    }
  }

  async function handleCreateRiskCheck() {
    if (!requireUnlocked()) return;
    if (!activeCreateImage) return;
    const tags = parseTags(activeCreateDraft.tags);
    const replacement = createImageReplacements[activeCreateImage.id];
    const imageBase64 = replacement?.file
      ? await fileToDataUrl(replacement.file)
      : activeCreateImage.previewDataUrl || (activeCreateImage.file ? await fileToDataUrl(activeCreateImage.file) : "");

    runRiskCheck({
      platform: "redbubble",
      title: activeCreateDraft.title || "",
      description: activeCreateDraft.description || "",
      main_tag: tags[0] || "",
      primary_tag: tags[0] || "",
      supporting_tags: tags.slice(1),
      image_base64: imageBase64,
    });
  }

  async function handleEditRiskCheck() {
    if (!requireUnlocked()) return;
    if (!editingDesign?.id) return;
    const imageBase64 = pendingReplacementFile
      ? await fileToDataUrl(pendingReplacementFile)
      : editingImage?.previewDataUrl || "";

    runRiskCheck({
      platform: "redbubble",
      design_id: editingDesign.id,
      title: form.title || "",
      description: form.description || "",
      main_tag: form.main_tag || "",
      primary_tag: form.main_tag || "",
      supporting_tags: parseTags(form.supporting_tags),
      image_r2_key: editingDesign.image_r2_key || "",
      image_base64: imageBase64,
    });
  }

  const filteredDesigns = useMemo(() => {
    return designs.filter((design) => designMatchesQuery(design, query));
  }, [designs, query]);

  const totalPages = Math.max(1, Math.ceil(filteredDesigns.length / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const visibleDesigns = filteredDesigns.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage);
  const allVisibleSelected =
    visibleDesigns.length > 0 && visibleDesigns.every((design) => selectedIds.includes(design.id));

  useEffect(() => {
    const currentIds = new Set(designs.map(stableDesignId).filter(Boolean));
    const knownIds = knownDesignIdsRef.current;
    const addedDesigns = knownIds.size > 0
      ? designs.filter((design) => {
          const id = stableDesignId(design);
          return id && !knownIds.has(id);
        })
      : [];

    knownDesignIdsRef.current = currentIds;

    if (!query.trim()) {
      setFilterNotice("");
      return;
    }

    if (addedDesigns.length > 0 && addedDesigns.every((design) => !designMatchesQuery(design, query))) {
      setFilterNotice("Designs imported. Clear search to see all new items.");
    }
  }, [designs, query]);

  async function refreshAfterMutation() {
    if (typeof onRefreshFromBackend === "function") {
      await onRefreshFromBackend();
    }
  }

  useEffect(() => {
    const unchanged = !pendingReplacementFile && !isPreviewCleared &&
      editingId !== "new" && originalForm.current && JSON.stringify(form) === JSON.stringify(originalForm.current);
    onUnsavedChangesChange?.(hasUnsavedChanges && !unchanged);
  }, [hasUnsavedChanges, form, editingId, pendingReplacementFile, isPreviewCleared, onUnsavedChangesChange]);

  function updateForm(field, value) {
    markDirty();
    setForm((current) => ({ ...current, [field]: value }));
  }

  function mergeFormIntoDesign(design) {
    if (!design) return design;
    return {
      ...design,
      filename: form.filename || design.filename,
      title: form.title,
      description: form.description,
      primary_tag: form.main_tag,
      main_tag: form.main_tag,
      supporting_tags: form.supporting_tags,
      copy_link: form.copy_link,
      sticker_color: form.sticker_color,
      stickers_color_enabled: form.stickers_color_enabled,
    };
  }

  function persistEditingForm() {
    if (!editingId || editingId === "new") return;
    onDesignsChange((current) => current.map((design) => (
      design.id === editingId ? mergeFormIntoDesign(design) : design
    )));
  }

  function startAdd() {
    if (!requireUnlocked()) return;
    setOpenActionId(null);
    setEditingId("new");
    markClean();
    setForm(EMPTY_FORM);
    setCreateError("");
    setCreateUploadError("");
    setSessionImages([]);
    setCreateImageIds([]);
    setActiveCreateIndex(0);
    setCreateDrafts({});
    onEditorOpen?.("create", 0);
    console.log("[PodPilot] Add New opened for marketplace redbubble");
  }

  function handleAddLocalDesignDraft() {
    if (createImageIds.length >= MAX_CREATE_DESIGNS) {
      setCreateError(`${MAX_CREATE_DESIGNS_MESSAGE} Remove a design before adding more.`);
      return;
    }

    setCreateError("");
    markDirty();
    const newId = makeTempDraftId();
    const newImage = {
      id: newId,
      name: "design.png",
      size: 0,
      file: null,
      previewUrl: "",
      previewDataUrl: "",
      matched: false,
      storedName: "",
      imagePath: "",
      imageUrl: "",
    };

    setSessionImages((current) => [...current, newImage]);
    setCreateImageIds((current) => {
      const nextIds = [...current, newId];
      setActiveCreateIndex(nextIds.length - 1);
      return nextIds;
    });
    setCreateDrafts((currentDrafts) => ({
      ...currentDrafts,
      [newId]: makeCreateDraft(newImage)
    }));
  }

  function handleAddLocalDesignDraftInEdit() {
    markDirty();
    const newId = makeTempDraftId();
    const newDesign = {
      id: newId,
      filename: "",
      marketplace: "redbubble",
      title: "",
      description: "",
      primary_tag: "",
      main_tag: "",
      supporting_tags: "",
      copy_link: "",
      sticker_color: "#000000",
      stickers_color_enabled: "Off",
      image_r2_key: "",
      thumbnail_url: "",
      image_url: "",
      imageFile: null,
      imagePreviewUrl: "",
    };
    onDesignsChange((current) => [
      newDesign,
      ...current.map((design) => (design.id === editingId ? mergeFormIntoDesign(design) : design)),
    ]);
    startEdit(newDesign);
  }

  async function removeCreateDesignLocally(imageId) {
    if (!imageId) return;
    const name = createDrafts[imageId]?.title || getCreateImageById(imageId)?.file?.name;
    if (!await confirmDesignRemoval({ draft: true, name })) return;

    setCreateImageReplacements((current) => {
      const next = { ...current };
      if (next[imageId]?.previewUrl) URL.revokeObjectURL(next[imageId].previewUrl);
      delete next[imageId];
      return next;
    });
    setClearedCreateImageIds((current) => {
      const next = new Set(current);
      next.delete(imageId);
      return next;
    });
    setCreateDrafts((current) => {
      const next = { ...current };
      delete next[imageId];
      return next;
    });
    setSessionImages((current) => current.filter((item) => item.id !== imageId));
    setCreateImageIds((current) => {
      const next = current.filter((id) => id !== imageId);
      setActiveCreateIndex((index) => Math.max(0, Math.min(index, next.length - 1)));
      return next;
    });
    showToast("Draft discarded.", "success");
  }

  async function deleteEditingDesign() {
    if (!editingDesign || !requireUnlocked()) return;
    const draft = isLocalId(editingDesign.id);
    if (!await confirmDesignRemoval({ draft, name: form.title || editingDesign.filename })) return;
    const currentIndex = editVisibleDesigns.findIndex((design) => design.id === editingDesign.id);
    const nextDesign = editVisibleDesigns[currentIndex + 1] || editVisibleDesigns[currentIndex - 1] || null;
    const result = await deleteDesign(editingDesign.id);
    if (!result?.deletedIds.includes(editingDesign.id)) {
      showToast(getApiErrorMessage(result?.error, "Could not delete the design."), "error");
      return;
    }
    resetImageReplacementState();
    if (nextDesign && nextDesign.id !== editingDesign.id) {
      startEdit(nextDesign);
    } else {
      setEditingId(null);
      setForm(EMPTY_FORM);
    }
    showToast(draft ? "Draft discarded." : "Design deleted.", "success");
  }

  async function uploadCreateImages(acceptedFiles, fileRejections) {
    if (!requireUnlocked()) return;
    setCreateUploadError("");

    const skippedCount = fileRejections?.length || 0;
    if (skippedCount > 0) {
      if (acceptedFiles.length === 0) {
        setCreateUploadError("Unsupported file type. Please upload PNG or JPEG designs only.");
        return;
      } else {
        setCreateUploadError(`${skippedCount} file${skippedCount === 1 ? ' was' : 's were'} skipped because only PNG and JPEG designs are supported.`);
      }
    }

    if (acceptedFiles.length === 0) {
      return;
    }

    const remainingSlots = Math.max(MAX_CREATE_DESIGNS - createImageIds.length, 0);
    if (remainingSlots <= 0) {
      setCreateUploadError(`${MAX_CREATE_DESIGNS_MESSAGE} Remove a design before adding more.`);
      return;
    }

    const acceptedImageFiles = acceptedFiles.slice(0, remainingSlots);
    const slotsSkippedCount = acceptedFiles.length - acceptedImageFiles.length;
    if (slotsSkippedCount > 0) {
      setCreateUploadError((prev) => {
        const slotsMsg = `${MAX_CREATE_DESIGNS_MESSAGE} ${slotsSkippedCount} image${slotsSkippedCount === 1 ? "" : "s"} not added.`;
        return prev ? `${prev} ${slotsMsg}` : slotsMsg;
      });
    }

    setIsCreateUploading(true);

    try {
      // Only create local previews — do NOT upload to R2 yet.
      // R2 upload + design creation happens in saveCreatedDesigns.
      const nextImages = await Promise.all(acceptedImageFiles.map(async (file) => {
        const previewDataUrl = await createImagePreviewDataUrl(file);
        return {
          id: `${file.name}-${file.lastModified}-${file.size}`,
          name: file.name,
          size: file.size,
          file, // keep the raw File object for later upload
          previewUrl: URL.createObjectURL(file),
          previewDataUrl,
          matched: false,
          storedName: "",
          imagePath: "",
          imageUrl: "",
        };
      }));

      setSessionImages((current) => [...current, ...nextImages]);
      setCreateImageIds((current) => [...current, ...nextImages.map((image) => image.id)]);
      console.log("[PodPilot] selected files (draft only, not uploaded yet)", nextImages.map((i) => i.name));
      setActiveCreateIndex(createImageIds.length);
      setCreateDrafts((currentDrafts) => {
        const nextDrafts = { ...currentDrafts };
        nextImages.forEach((image) => {
          nextDrafts[image.id] = nextDrafts[image.id] || makeCreateDraft(image);
        });
        return nextDrafts;
      });
    } catch (error) {
      setCreateUploadError(error.message || "Could not process images.");
    } finally {
      setIsCreateUploading(false);
    }
  }

  const createDropzone = useDropzone({
    onDrop: uploadCreateImages,
    accept: {
      "image/png": [".png"],
      "image/jpeg": [".jpg", ".jpeg"]
    },
    multiple: true,
    noClick: true,
    noKeyboard: true
  });

  useEffect(() => {
    if (autoOpenCreate) {
      startAdd();
    }
  }, [autoOpenCreate, createSignal]);

  useEffect(() => {
    if (!editorMode || editingId || isLoading || !designsLoaded) return;
    if (editorKind === "create") {
      startAdd();
      return;
    }
    if (designs.length === 0) {
      onEditorUnavailable?.();
      return;
    }
    const selectedId = String(selectedDesignId || "").trim();
    const idIndex = selectedId ? designs.findIndex((design) => design.id === selectedId) : -1;
    if (selectedId && idIndex === -1) {
      onEditorUnavailable?.();
      return;
    }
    const safeIndex = idIndex >= 0 ? idIndex : Math.max(0, Math.min(selectedDesignIndex || 0, designs.length - 1));
    startEdit(designs[safeIndex]);
  }, [designs, designsLoaded, editingId, editorKind, editorMode, isLoading, selectedDesignId, selectedDesignIndex]);

  useEffect(() => {
    if (!editorMode || editorKind !== "design" || isLoading || !designsLoaded) return;
    const selectedId = String(selectedDesignId || "").trim();
    if (!selectedId || editingId === selectedId) return;
    const design = designs.find((item) => item.id === selectedId);
    if (!design) {
      onEditorUnavailable?.();
      return;
    }
    persistEditingForm();
    startEdit(design);
  }, [designs, designsLoaded, editingId, editorKind, editorMode, isLoading, selectedDesignId]);

  // ── Close 3-dot menu on outside click / scroll / Escape ─────────────────
  useEffect(() => {
    if (!openActionId) return undefined;

    function onDocClick(e) {
      const t = e.target.closest && e.target.closest(".action-menu, .action-menu-trigger");
      if (t) return;
      setOpenActionId(null);
    }
    function onKey(e) {
      if (e.key === "Escape") setOpenActionId(null);
    }
    function onScroll() { setOpenActionId(null); }

    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [openActionId]);

  // ── Close edit-page Copy/Paste dropdowns on outside click / Escape ─────
  useEffect(() => {
    if (!openEditMenu) return undefined;
    function onDocClick(e) {
      const t = e.target.closest && e.target.closest(".toolbar-menu-wrap");
      if (t) return;
      setOpenEditMenu(null);
    }
    function onKey(e) {
      if (e.key === "Escape") setOpenEditMenu(null);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [openEditMenu]);

  function startEdit(design) {
    setOpenActionId(null);
    setEditingId(design.id);
    resetImageReplacementState();
    const initial = {
      filename: design.filename || "",
      title: design.title || "",
      description: design.description || "",
      main_tag: design.main_tag || "",
      supporting_tags: design.supporting_tags || "",
      copy_link: design.copy_link || "",
      sticker_color: design.sticker_color || "",
      stickers_color_enabled: design.stickers_color_enabled || "Off"
    };
    originalForm.current = initial;
    setForm(initial);
    const index = designs.findIndex((item) => item.id === design.id);
    onSelectedDesignIndexChange?.(index >= 0 ? index : 0);
    onSelectedDesignIdChange?.(design.id || "");
    onEditorOpen?.("design", index >= 0 ? index : 0, design.id || "");
    markClean();
  }

  function cancelEdit(silent = false, navigateBack = true) {
    if (!silent) {
      onBackToDesigns?.();
      return;
    }

    setEditingId(null);
    setForm(EMPTY_FORM);
    setCreateError("");
    resetImageReplacementState();
    setCreateImageReplacements({});
    setClearedCreateImageIds(new Set());
    markClean();
    if (navigateBack) onBackToDesigns?.();
  }

  async function saveDesign(event, navigateBack = true) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    if (!requireUnlocked() || isSavingAllCopyLinks) return;
    if (form.title.trim().length === 0) {
      setCreateError("Title is required.");
      return;
    }
    const issue = listingIssue(form, "redbubble");
    if (issue) { setCreateError(issue); showToast(issue, "error"); return; }
    const currentDesign = designs.find((design) => design.id === editingId);
    const filename = editingId === "new" ? form.filename.trim() : currentDesign?.filename || form.filename.trim();

    setCreateError("");
    setIsSavingDesign(true);
    setSaveProgress(null);

    try {
      if (editingId === "new") {
        const created = await createDesign({
          filename,
          marketplace: "redbubble",
          title: form.title.trim(),
          description: form.description.trim(),
          primary_tag: form.main_tag.trim(),
          main_tag: form.main_tag.trim(),
          supporting_tags: form.supporting_tags.trim(),
          copy_link: form.copy_link.trim(),
        });
        onDesignsChange((current) => [created, ...current.filter((design) => design.id !== created.id)]);
      } else if (isLocalId(editingId)) {
        const fileToUpload = pendingReplacementFile || getLocalDraftFile(currentDesign);
        let savedKey = undefined;
        if (fileToUpload) {
          setSaveProgress({
            percent: 0,
            loadedBytes: 0,
            totalBytes: fileToUpload.size,
            currentFileName: fileToUpload.name,
            status: "Uploading"
          });
          const uploadResp = await uploadStandaloneImages([fileToUpload], "redbubble", (progressEvent) => {
            const percent = fileToUpload.size > 0 ? Math.min(Math.round((progressEvent.loaded / fileToUpload.size) * 70), 70) : 0;
            setSaveProgress({
              percent,
              loadedBytes: progressEvent.loaded,
              totalBytes: fileToUpload.size,
              currentFileName: fileToUpload.name,
              status: "Uploading"
            });
          });
          const saved = Array.isArray(uploadResp?.files) ? uploadResp.files[0] : {};
          savedKey = saved?.image_r2_key;
          setSaveProgress(current => current ? { ...current, percent: 70, status: "Processing" } : null);
        }

        const created = await createDesign({
          filename,
          marketplace: "redbubble",
          title: form.title.trim(),
          description: form.description.trim(),
          primary_tag: form.main_tag.trim(),
          main_tag: form.main_tag.trim(),
          supporting_tags: form.supporting_tags.trim(),
          copy_link: form.copy_link.trim(),
          image_r2_key: savedKey,
        });
        setSaveProgress(current => current ? { ...current, percent: 100, status: "Completed" } : null);
        revokeLocalDraftPreview(currentDesign);
        onDesignsChange((current) => [created, ...current.filter((design) => design.id !== editingId && design.id !== created.id)]);
        if (fileToUpload) onImagesUploaded?.();
      } else {
        let imageUpdate = null;
        if (pendingReplacementFile) {
          await clearCachedDesignImages(currentDesign, userId);
          setSaveProgress({
            percent: 0,
            loadedBytes: 0,
            totalBytes: pendingReplacementFile.size,
            currentFileName: pendingReplacementFile.name,
            status: "Uploading"
          });
          imageUpdate = await uploadDesignImage(editingId, pendingReplacementFile, (progressEvent) => {
            const percent = pendingReplacementFile.size > 0 ? Math.min(Math.round((progressEvent.loaded / pendingReplacementFile.size) * 70), 70) : 0;
            setSaveProgress({
              percent,
              loadedBytes: progressEvent.loaded,
              totalBytes: pendingReplacementFile.size,
              currentFileName: pendingReplacementFile.name,
              status: "Uploading"
            });
          });
          setSaveProgress(current => current ? { ...current, percent: 70, status: "Processing" } : null);
        }
        const updated = await updateDesign(editingId, {
          title: form.title.trim(),
          description: form.description.trim(),
          primary_tag: form.main_tag.trim(),
          main_tag: form.main_tag.trim(),
          supporting_tags: form.supporting_tags.trim(),
          copy_link: form.copy_link.trim(),
        });
        setSaveProgress(current => current ? { ...current, percent: 100, status: "Completed" } : null);
        onDesignsChange((current) => current.map((design) => (design.id === editingId ? { ...design, ...(imageUpdate || {}), ...updated } : design)));
        if (pendingReplacementFile) onImagesUploaded?.();
      }
      await refreshAfterMutation();
      cancelEdit(true, navigateBack);
      return true;
    } catch (saveError) {
      logFailingRequest(saveError);
      const detail = saveError.response?.data?.detail;
      const status = saveError.response?.status;
      let finalMessage = typeof detail === "string" ? detail : saveError.message || "Could not save design.";
      if (finalMessage.includes("Authentication service is temporarily unavailable") && status !== 503) {
        finalMessage = saveError.message || "Could not save design.";
      }
      setCreateError(finalMessage);
    } finally {
      setIsSavingDesign(false);
      setSaveProgress(null);
    }
  }

  async function saveAllDesigns() {
    if (!requireUnlocked() || isSavingDesign || isSavingAllCopyLinks) return;
    const currentDesign = designs.find((design) => design.id === editingId);
    if (!currentDesign) {
      showToast("Choose a design before saving all.", "error");
      return;
    }

    const designsToSave = designs.map((design) => (
      design.id === editingId ? mergeFormIntoDesign(design) : design
    ));
    const issue = firstListingIssue(designsToSave, "redbubble");
    if (issue) {
      showToast(issue.message, "error");
      return;
    }
    const backendDesigns = designsToSave.filter((design) => design?.id && !isLocalId(design.id));
    setIsSavingAllCopyLinks(true);
    setCreateError("");
    setSaveProgress({
      percent: 20,
      loadedBytes: 0,
      totalBytes: 0,
      currentFileName: `Saving ${designsToSave.length} designs...`,
      status: "Processing"
    });

    try {
      const result = backendDesigns.length > 0
        ? await batchUpdateDesigns(backendDesigns.map((design) => ({
            id: design.id,
            title: String(design.title || "").trim(),
            description: String(design.description || "").trim(),
            primary_tag: String(design.main_tag || design.primary_tag || "").trim(),
            main_tag: String(design.main_tag || design.primary_tag || "").trim(),
            supporting_tags: design.supporting_tags || "",
            copy_link: String(design.copy_link || "").trim(),
          })))
        : { updated: 0, designs: [] };
      const draftById = new Map(designsToSave.map((design) => [design.id, design]));
      const updatedById = new Map((result?.designs || []).map((design) => [design.id, design]));
      const updatedBackendCount = Number(result?.updated || 0);

      onDesignsChange((current) => current.map((design) => {
        const draft = draftById.get(design.id);
        const updated = updatedById.get(design.id);
        return updated ? { ...design, ...(draft || {}), ...updated } : { ...design, ...(draft || {}) };
      }));
      markClean();
      setSaveProgress({
        percent: 100,
        loadedBytes: 0,
        totalBytes: 0,
        currentFileName: "",
        status: "Completed"
      });

      if (updatedBackendCount !== backendDesigns.length) {
        showToast(`Saved ${updatedBackendCount} of ${backendDesigns.length} existing designs. Some designs could not be updated.`, "error");
      } else {
        showToast(`Saved ${designsToSave.length} Redbubble designs.`);
      }
      await refreshAfterMutation();
    } catch (error) {
      logFailingRequest(error);
      const message = error?.response?.data?.detail || error?.message || "Could not save all designs.";
      showToast(typeof message === "string" ? message : "Could not save all designs.", "error");
    } finally {
      setIsSavingAllCopyLinks(false);
      setSaveProgress(null);
    }
  }

  function getCreateImageById(imageId) {
    // Look first in this session's just-uploaded images, then fall back to
    // the parent's uploadedImages list.
    return sessionImages.find((image) => image.id === imageId)
        || uploadedImages.find((image) => image.id === imageId);
  }

  function updateCreateDraft(field, value) {
    const imageId = createImageIds[activeCreateIndex];
    if (!imageId) return;
    setCreateError("");
    markDirty();

    const image = getCreateImageById(imageId);
    setCreateDrafts((currentDrafts) => ({
      ...currentDrafts,
      [imageId]: {
        ...(currentDrafts[imageId] || makeCreateDraft(image)),
        [field]: value
      }
    }));
  }

  function toggleCreateImage(image) {
    setCreateError("");
    markDirty();
    setCreateImageIds((currentIds) => {
      if (currentIds.includes(image.id)) {
        const nextIds = currentIds.filter((id) => id !== image.id);
        setActiveCreateIndex((currentIndex) => Math.min(currentIndex, Math.max(0, nextIds.length - 1)));
        return nextIds;
      }

      setCreateDrafts((currentDrafts) => ({
        ...currentDrafts,
        [image.id]: currentDrafts[image.id] || makeCreateDraft(image)
      }));
      return [...currentIds, image.id];
    });
  }

  function normalizeAiListingResult(result, currentMetadata = {}) {
    if (!result) return null;
    const title = result.title || result.design_title || "";
    const description = result.description || "";
    
    let main_tag = result.main_tag || result.primary_tag || "";
    let supporting_tags = result.supporting_tags || result.tags || result.keywords || "";
    
    if (Array.isArray(main_tag)) {
      main_tag = main_tag[0] || "";
    }
    main_tag = String(main_tag).trim();
    
    let tagList = [];
    if (Array.isArray(supporting_tags)) {
      tagList = supporting_tags.map(t => String(t).trim()).filter(Boolean);
    } else if (typeof supporting_tags === "string") {
      tagList = supporting_tags.split(/,|;/).map(t => String(t).trim()).filter(Boolean);
    }
    
    if (main_tag) {
      const mainTagLower = main_tag.toLowerCase();
      tagList = tagList.filter(t => t.toLowerCase() !== mainTagLower);
    }
    
    const uniqueTags = [];
    const seen = new Set();
    for (const tag of tagList) {
      const lower = tag.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        uniqueTags.push(tag);
      }
    }
    
    const normalized = {
      title,
      description,
      main_tag,
      supporting_tags: uniqueTags.join(", "),
    };
    validateAiListingQuality(normalized, currentMetadata);
    return normalized;
  }

  function logAiListingRequest({ designIndex, designId, filename, hasLocalFile, imageSource }) {
    console.info(
      `[PodPilot][AI Listing] request designIndex=${designIndex} designId=${designId || ""} filename=${filename || ""} hasLocalFile=${Boolean(hasLocalFile)} imageSource=${imageSource || "none"}`
    );
  }

  async function handleCreateAiGenerate() {
    if (!requireUnlocked()) return;
    if (!activeCreateImage || isAiGenerating) return;
    setOpenCreateMenu(null);
    setAiTarget("create");
    setAiError("");
    setAiResult(null);
    setIsAiGenerating(true);

    const requestDesignId = activeCreateImage.id;
    const replacement = createImageReplacements[requestDesignId];
    const requestFile = replacement?.file || activeCreateImage.file || null;
    logAiListingRequest({
      designIndex: activeCreateIndex,
      designId: requestDesignId,
      filename: requestFile?.name || activeCreateImage.name || "",
      hasLocalFile: Boolean(requestFile),
      imageSource: requestFile ? "local-file" : (activeCreateImage.previewDataUrl ? "local-preview" : "none"),
    });

    try {
      const tags = parseTags(activeCreateDraft.tags);
      const result = await generateDraftListingContent("redbubble", {
        filename: requestFile?.name || activeCreateImage.name || "",
        title: activeCreateDraft.title,
        description: activeCreateDraft.description,
        primary_tag: tags[0] || "",
        supporting_tags: tags.slice(1).join(", "),
      }, requestFile);

      if (activeCreateAiDesignIdRef.current !== requestDesignId) {
        showToast("AI result ignored because the selected design changed.", "warning");
        return;
      }

      const normalized = normalizeAiListingResult(result, {
        title: activeCreateDraft.title,
        description: activeCreateDraft.description,
        primary_tag: tags[0] || "",
        supporting_tags: tags.slice(1).join(", "),
      });
      if (normalized) {
        updateCreateDraft("title", normalized.title || activeCreateDraft.title);
        updateCreateDraft("description", normalized.description || activeCreateDraft.description);
        const combinedTags = [normalized.main_tag, normalized.supporting_tags].filter(Boolean).join(", ");
        updateCreateDraft("tags", combinedTags);
        showToast("AI listing applied.", "success");
        setActiveTab("Info");
      }
      setAiError("");
    } catch (error) {
      handleAiGenerationFailure(error);
      setAiError("");
    } finally {
      setIsAiGenerating(false);
    }
  }

  function applyCreateAiResult() {
    // No-op
  }

  async function handleEditAiGenerate() {
    if (!requireUnlocked()) return;
    if (!editingDesign?.id || isAiGenerating) return;
    setOpenEditMenu(null);
    setAiTarget("edit");
    setAiError("");
    setAiResult(null);
    setIsAiGenerating(true);

    const requestDesignId = editingDesign.id;
    const requestFile = pendingReplacementFile || (isLocalId(editingDesign.id) ? getLocalDraftFile(editingDesign) : null);
    logAiListingRequest({
      designIndex: activeEditIndex,
      designId: requestDesignId,
      filename: requestFile?.name || editingDesign.filename || form.filename || "",
      hasLocalFile: Boolean(requestFile),
      imageSource: requestFile ? "local-file" : (editingDesign.ai_preview_r2_key ? "ai-preview" : (editingDesign.image_r2_key ? "saved-r2" : "none")),
    });

    try {
      const currentMetadata = {
        filename: editingDesign.filename || "",
        title: form.title,
        description: form.description,
        primary_tag: form.main_tag,
        supporting_tags: form.supporting_tags,
      };
      const result = requestFile
        ? await generateDraftListingContent("redbubble", { ...currentMetadata, filename: requestFile.name || currentMetadata.filename }, requestFile)
        : await generateListingContent(editingDesign.id, "redbubble", currentMetadata);

      if (activeEditAiDesignIdRef.current !== requestDesignId) {
        showToast("AI result ignored because the selected design changed.", "warning");
        return;
      }

      const normalized = normalizeAiListingResult(result, currentMetadata);
      if (normalized) {
        setForm((current) => ({
          ...current,
          title: normalized.title || current.title,
          description: normalized.description || current.description,
          main_tag: normalized.main_tag || current.main_tag,
          supporting_tags: normalized.supporting_tags || current.supporting_tags,
        }));
        showToast("AI listing applied.", "success");
      }
      setAiError("");
    } catch (error) {
      handleAiGenerationFailure(error);
      setAiError("");
    } finally {
      setIsAiGenerating(false);
    }
  }

  function applyEditAiResult() {
    // No-op
  }

  function closeAiModal() {
    if (isAiGenerating) return;
    setAiResult(null);
    setAiError("");
  }

  function handleCreateTrademarkCurrent() {
    if (!activeCreateImage) return;
    const tags = parseTags(activeCreateDraft.tags);
    runTrademarkChecks([{
      designId: activeCreateImage.id,
      label: activeCreateDraft.title || activeCreateImage.name || "Current design",
      payload: {
        title: activeCreateDraft.title || "",
        primary_tag: tags[0] || "",
        main_tag: tags[0] || "",
        supporting_tags: tags.slice(1).join(", "),
        description: activeCreateDraft.description || "",
      },
    }]);
    setOpenCreateMenu(null);
  }

  function handleCreateTrademarkAll() {
    const batch = selectedCreateImages;
    if (batch.length === 0) return;
    
    const items = batch.map((img) => {
      const draft = createDrafts[img.id] || makeCreateDraft(img);
      const tags = parseTags(draft.tags);
      return {
        designId: img.id,
        label: draft.title || img.name || "Design",
        payload: {
          title: draft.title || "",
          primary_tag: tags[0] || "",
          main_tag: tags[0] || "",
          supporting_tags: tags.slice(1).join(", "),
          description: draft.description || "",
        }
      };
    });
    
    runTrademarkChecks(items);
    setOpenCreateMenu(null);
  }


  async function handleRetryDesignCreate(item) {
    if (!requireUnlocked()) return;
    
    setBatchItems(current => current.map(x => x.id === item.id ? { ...x, status: 'generating', error: '' } : x));
    
    const image = item.image;
    const draft = createDrafts[image.id] || makeCreateDraft(image);
    const tags = parseTags(draft.tags);
    
    try {
      const replacement = createImageReplacements[image.id];
      const requestFile = replacement?.file || image.file || null;
      logAiListingRequest({
        designIndex: createImageIds.indexOf(image.id),
        designId: image.id,
        filename: requestFile?.name || image.name || "",
        hasLocalFile: Boolean(requestFile),
        imageSource: requestFile ? "local-file" : (image.previewDataUrl ? "local-preview" : "none"),
      });
      const result = await generateDraftListingContent("redbubble", {
        filename: requestFile?.name || image.name || "",
        title: draft.title,
        description: draft.description,
        primary_tag: tags[0] || "",
        supporting_tags: tags.slice(1).join(", "),
      }, requestFile);
      
      const normalized = normalizeAiListingResult(result, {
        title: draft.title,
        description: draft.description,
        primary_tag: tags[0] || "",
        supporting_tags: tags.slice(1).join(", "),
      });

      setCreateDrafts((currentDrafts) => ({
        ...currentDrafts,
        [image.id]: {
          ...draft,
          title: normalized.title || draft.title,
          description: normalized.description || draft.description,
          tags: [normalized.main_tag, normalized.supporting_tags].filter(Boolean).join(", "),
        }
      }));
      
      setBatchItems(current => current.map(x => x.id === item.id ? { ...x, status: 'success' } : x));
    } catch (error) {
      const msg = isAiCreditsError(error) ? AI_CREDITS_REQUIRED_MESSAGE : getApiErrorMessage(error, "AI generation failed.");
      if (isAiCreditsError(error)) showAiCreditsRequiredToast();
      setBatchItems(current => current.map(x => x.id === item.id ? { ...x, status: 'failed', error: msg } : x));
    }
  }

  async function handleGenerateForAllCreate() {
    if (!requireUnlocked()) return;
    const batch = selectedCreateImages;
    if (batch.length < 2 || isGeneratingAll) return;
    const total = batch.length;

    setOpenCreateMenu(null);
    setAiError("");
    setAiResult(null);
    setAiRetrySeconds(0);
    setIsGeneratingAll(true);
    setToast(null);
    setShowBatchProgressModal(true);
    setGeneratingAllIndex(0);
    setGeneratingAllTotal(total);
    setGeneratingAllError("");
    stopGeneratingAllRef.current = false;

    // Initialize batchItems
    const initialItems = batch.map(image => ({
      id: image.id,
      name: image.name || "Unnamed Design",
      status: 'pending',
      error: '',
      image: image
    }));
    setBatchItems(initialItems);

    let successCount = 0;
    let failedCount = 0;
    let stoppedForCredits = false;

    for (let i = 0; i < total; i++) {
      if (stopGeneratingAllRef.current) {
        setBatchItems(current => current.map(item => item.status === 'pending' ? { ...item, status: 'failed', error: 'Canceled by user.' } : item));
        break;
      }

      const image = batch[i];
      setGeneratingAllIndex(i + 1);
      setBatchItems(current => current.map(item => item.id === image.id ? { ...item, status: 'generating' } : item));

      const draft = createDrafts[image.id] || makeCreateDraft(image);
      const tags = parseTags(draft.tags);

      try {
        const replacement = createImageReplacements[image.id];
        const requestFile = replacement?.file || image.file || null;
        logAiListingRequest({
          designIndex: i,
          designId: image.id,
          filename: requestFile?.name || image.name || "",
          hasLocalFile: Boolean(requestFile),
          imageSource: requestFile ? "local-file" : (image.previewDataUrl ? "local-preview" : "none"),
        });
        const result = await retryRateLimitedRequest(
          () => generateDraftListingContent("redbubble", {
            filename: requestFile?.name || image.name || "",
            title: draft.title,
            description: draft.description,
            primary_tag: tags[0] || "",
            supporting_tags: tags.slice(1).join(", "),
          }, requestFile),
          { stopped: () => stopGeneratingAllRef.current, onWait: setAiRetrySeconds },
        );

        if (stopGeneratingAllRef.current) {
          break;
        }

        const normalized = normalizeAiListingResult(result, {
          title: draft.title,
          description: draft.description,
          primary_tag: tags[0] || "",
          supporting_tags: tags.slice(1).join(", "),
        });

        setCreateDrafts((currentDrafts) => ({
          ...currentDrafts,
          [image.id]: {
            ...draft,
            title: normalized.title || draft.title,
            description: normalized.description || draft.description,
            tags: [normalized.main_tag, normalized.supporting_tags].filter(Boolean).join(", "),
          }
        }));
        setBatchItems(current => current.map(item => item.id === image.id ? { ...item, status: 'success' } : item));
        successCount++;
      } catch (error) {
        if (stopGeneratingAllRef.current) {
          break;
        }
        failedCount++;
        const creditsError = isAiCreditsError(error);
        const msg = creditsError ? AI_CREDITS_REQUIRED_MESSAGE : getApiErrorMessage(error, "AI generation failed.");
        setBatchItems(current => current.map(item => item.id === image.id ? { ...item, status: 'failed', error: msg } : item));
        if (creditsError) {
          stoppedForCredits = true;
          setBatchItems(current => current.map(item => item.status === 'pending' ? { ...item, status: 'failed', error: msg } : item));
          break;
        }
      }
    }

    setIsGeneratingAll(false);
    if (stoppedForCredits) {
      setGeneratingAllError(`Generated ${successCount} of ${total} listings successfully. ${AI_CREDITS_REQUIRED_MESSAGE}`);
    } else if (stopGeneratingAllRef.current) {
      setGeneratingAllError("Generation stopped by user.");
    } else if (failedCount === 0) {
      setShowBatchProgressModal(false);
      showToast(`Generated ${successCount} of ${total} listings successfully.`);
    } else {
      setGeneratingAllError(`Generated ${successCount} of ${total} listings successfully. ${failedCount} failed.`);
    }
  }

  function moveCreateIndex(direction) {
    setActiveCreateIndex((currentIndex) => {
      if (createImageIds.length === 0) return 0;
      return (currentIndex + direction + createImageIds.length) % createImageIds.length;
    });
  }

  async function saveCreatedDesigns(event, navigateBack = true) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    if (!requireUnlocked() || isSavingCreated) return;
    if (createImageIds.length === 0) {
      setCreateError("Choose at least one image.");
      return;
    }
    if (createImageIds.length > MAX_CREATE_DESIGNS) {
      setCreateError(`${MAX_CREATE_DESIGNS_MESSAGE} Remove extra designs before saving.`);
      return;
    }

    const issue = firstListingIssue(createImageIds.map(id => createDrafts[id]), "redbubble");
    if (issue) {
      setActiveCreateIndex(issue.index);
      setCreateError(issue.message);
      showToast(issue.message, "error");
      return;
    }

    setCreateError("");
    setIsSavingCreated(true);
    setSaveProgress(null);
    console.log("[PodPilot] creating designs (Save All)", { count: createImageIds.length, marketplace: "redbubble" });

    stopCreateRef.current = false;
    const created = [];
    const savedImageIds = new Set();
    const totalToCreate = createImageIds.length;
    const failures = [];
    try {
      let createdDone = 0;
      for (const imageId of createImageIds) {
        if (stopCreateRef.current) break;
        const image = getCreateImageById(imageId);
        if (!image) continue;
        const draft = createDrafts[imageId] || makeCreateDraft(image);
        const tags = parseTags(draft.tags);

        const replacement = createImageReplacements[imageId];
        const isCleared = clearedCreateImageIds.has(imageId);
        const activeFile = replacement ? replacement.file : (isCleared ? null : image?.file);
        const filename = activeFile ? activeFile.name : (image?.name || "design.png");

        const title = (draft.title || "").trim();
        const description = (draft.description || "").trim();
        const safeTags = tags;

        setSaveProgress(current => ({
          stopping: current?.stopping,
          current: createdDone + 1,
          total: totalToCreate,
          percent: Math.round(createdDone / totalToCreate * 100),
          currentFileName: filename,
          status: activeFile ? "Uploading image" : "Saving design",
        }));
        try {
          let saved = {};
          if (activeFile) {
            const response = await retryRateLimitedUpload(() => uploadStandaloneImages([activeFile], "redbubble"), {
              stopped: () => stopCreateRef.current,
              onWait: (seconds) => setSaveProgress((current) => current && {
                ...current, status: seconds ? `Upload limit reached. Retrying in ${seconds}s…` : "Uploading image",
              }),
            });
            saved = response?.files?.[0] || {};
            if (!saved.image_r2_key) throw new Error("Image upload did not return a saved file.");
          }

          const row = await createDesign({
            filename: filename,
            marketplace: "redbubble",
            title,
            description,
            primary_tag: safeTags[0] || "",
            main_tag: safeTags[0] || "",
            supporting_tags: safeTags.slice(1).join(", "),
            copy_link: (draft.copy_link || "").trim(),
            image_r2_key: saved.image_r2_key || image.imagePath || undefined,
          });
          created.push(row);
          savedImageIds.add(imageId);
        } catch (error) {
          if (stopCreateRef.current) break;
          failures.push(`${filename}: ${getApiErrorMessage(error, "Could not save this design.")}`);
        }
        createdDone++;
      }
      if (failures.length) {
        throw new Error(`${created.length}/${totalToCreate} designs saved. ${failures.length} failed. ${failures.slice(0, 3).join(" • ")}`);
      }
      if (stopCreateRef.current && created.length === 0) {
        setCreateError("Upload stopped. No designs were saved.");
        return;
      }

      const createdIds = new Set(created.map((design) => design.id).filter(Boolean));
      onDesignsChange((current) => [...created, ...current.filter((design) => !createdIds.has(design.id))]);
      setSessionImages([]);
      await refreshAfterMutation();
      cancelEdit(true, navigateBack);
      if (stopCreateRef.current) {
        setFilterNotice(`Upload stopped. ${created.length} / ${totalToCreate} designs saved.`);
      }
      setSaveProgress(current => current ? { ...current, percent: 100, status: "Completed" } : null);
      if (created.length > 0) onImagesUploaded?.();
      return created.length === totalToCreate;
    } catch (saveError) {
      if (created.length) {
        const ids = new Set(created.map((design) => design.id));
        onDesignsChange((current) => [...created, ...current.filter((design) => !ids.has(design.id))]);
        setCreateImageIds((current) => current.filter((id) => !savedImageIds.has(id)));
        onImagesUploaded?.();
      }
      logFailingRequest(saveError);
      console.error("[PodPilot] create designs error", saveError);
      const detail = saveError.response?.data?.detail;
      const status = saveError.response?.status;
      let finalMessage = typeof detail === "string" ? detail : saveError.message || "Could not save designs.";
      if (finalMessage.includes("Authentication service is temporarily unavailable") && status !== 503) {
        finalMessage = saveError.message || "Could not save designs.";
      }
      setCreateError(finalMessage);
    } finally {
      setIsSavingCreated(false);
      setSaveProgress(null);
    }
  }

  async function deleteDesign(id) {
    if (!requireUnlocked()) return;
    setOpenActionId(null);
    if (isLocalId(id)) {
      revokeLocalDraftPreview(designs.find((design) => design.id === id));
      onDesignsChange((current) => current.filter((design) => design.id !== id));
      setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
      return { deletedIds: [id], failedIds: [] };
    }
    const targetDesign = designs.find((design) => design.id === id);
    try {
      const response = await batchDeleteDesigns([id]);
      const result = Array.isArray(response?.results) ? response.results[0] : null;
      if (!result?.success) {
        throw new Error(result?.reason || "Design delete failed.");
      }
      await clearCachedDesignImages(targetDesign, userId);
      // Only remove from UI after backend confirms deletion.
      onDesignsChange((current) => current.filter((design) => design.id !== id));
      setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
      await refreshAfterMutation();
      return { deletedIds: [id], failedIds: [] };
    } catch (error) {
      console.warn("[PodPilot] delete design failed:", error?.message || error);
      return { deletedIds: [], failedIds: [id], error };
      // Do NOT remove from UI — backend didn't confirm.
    }
  }

  async function deleteSelected() {
    if (!requireUnlocked()) return;
    if (selectedIds.length === 0) return;
    if (isDeletingMany) return;
    const ids = [...selectedIds];
    setIsDeletingMany(true);
    startDeleteProgress(ids.length);
    try {
      const result = await deleteDesignBatch({
        ids,
        designs,
        userId,
        deleteBackendDesigns: batchDeleteDesigns,
        onDesignsChange,
        setSelectedIds,
        updateProgress: updateDeleteProgress,
        isCancelled: () => deleteCancelRequestedRef.current,
        revokeLocalDraftPreview,
      });
      finishDeleteProgress(ids.length, result.deletedIds.length, result.failedIds.length, {
        cancelled: result.cancelled,
        completed: result.completed ?? ids.length,
      });
      if (result.deletedIds.length > 0) {
        await refreshAfterMutation();
      }
    } finally {
      setIsDeletingMany(false);
    }
  }

  async function copySelectedToTeePublic() {
    if (!requireUnlocked()) return;
    if (selectedIds.length === 0 || isCopyingSelected) return;
    const ids = [...selectedIds];
    setIsCopyingSelected(true);
    try {
      const response = await copyDesignsToMarketplace(ids, "teepublic");
      const copied = Number(response?.copied || 0);
      const failed = Number(response?.failed || 0);
      const firstReason = String(response?.first_failure_reason || response?.results?.find?.((result) => !result?.success)?.reason || "").trim();
      if (failed > 0) {
        showToast(`Copied ${copied} designs. ${failed} failed${firstReason ? `: ${firstReason}` : "."}`, copied > 0 ? "warning" : "error");
      } else {
        showToast(`Copied ${copied} designs to TeePublic`);
      }
      setSelectedIds([]);
      setConfirmCopy(null);
      if (typeof onDesignsCopied === "function") {
        onDesignsCopied("teepublic", Array.isArray(response?.designs) ? response.designs : []);
      } else if (typeof onRefreshFromBackend === "function") {
        onRefreshFromBackend();
      }
    } catch (error) {
      const detail = error.response?.data?.detail;
      showToast(typeof detail === "string" ? detail : error.message || "Could not copy selected designs.", "error");
    } finally {
      setIsCopyingSelected(false);
    }
  }

  function startDeleteProgress(total) {
    if (deleteAutoCloseTimerRef.current) clearTimeout(deleteAutoCloseTimerRef.current);
    deleteCancelRequestedRef.current = false;
    setDeleteProgress({
      status: "running",
      total,
      completed: 0,
      percent: 0,
      deletedCount: 0,
      failedCount: 0,
      current: total > 0 ? 1 : 0,
      canCancel: total > 1,
      cancelRequested: false,
      stage: "Removing designs and related files from your workspace.",
    });
  }

  function updateDeleteProgress(completed, total, deletedCount, failedCount = 0, meta = {}) {
    const nextCurrent = completed >= total ? total : completed + 1;
    setDeleteProgress({
      status: "running",
      total,
      completed,
      percent: total > 0 ? Math.round((completed / total) * 100) : 100,
      deletedCount,
      failedCount,
      current: nextCurrent,
      currentId: meta.currentId || "",
      canCancel: total > 1 && !deleteCancelRequestedRef.current && completed < total,
      cancelRequested: deleteCancelRequestedRef.current,
      stage: deleteCancelRequestedRef.current
        ? "Finishing the current deletion, then PodPilot will stop."
        : "Removing designs and related files from your workspace.",
    });
  }

  function finishDeleteProgress(total, deletedCount, failedCount = 0, { cancelled = false, completed = total } = {}) {
    const status = cancelled ? "cancelled" : failedCount > 0 ? "error" : "success";
    setDeleteProgress({
      status,
      total,
      completed,
      percent: status === "success" ? 100 : Math.round((completed / Math.max(total, 1)) * 100),
      deletedCount,
      failedCount,
      current: Math.min(total, Math.max(1, completed)),
      canCancel: false,
      cancelRequested: false,
      stage: cancelled
        ? "Deletion stopped. Remaining designs were left untouched."
        : failedCount > 0
          ? `${failedCount} design${failedCount === 1 ? "" : "s"} could not be deleted. Please try again.`
          : `Deleted ${deletedCount} design${deletedCount === 1 ? "" : "s"}.`,
    });
    if (!cancelled && failedCount === 0) {
      deleteAutoCloseTimerRef.current = setTimeout(() => {
        setIsDeleting(false);
        setDeleteProgress(null);
        setConfirmDelete(null);
      }, 700);
    }
  }

  function requestDeleteCancel() {
    deleteCancelRequestedRef.current = true;
    setDeleteProgress((current) => current ? {
      ...current,
      canCancel: false,
      cancelRequested: true,
      stage: "Finishing the current deletion, then PodPilot will stop.",
    } : current);
  }

  function toggleVisibleSelection() {
    if (allVisibleSelected) {
      setSelectedIds((current) =>
        current.filter((id) => !visibleDesigns.some((design) => design.id === id))
      );
      return;
    }

    setSelectedIds((current) => Array.from(new Set([...current, ...visibleDesigns.map((design) => design.id)])));
  }

  function toggleSelection(id) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]
    );
  }

  const editingDesign = editingId && editingId !== "new"
    ? designs.find((design) => design.id === editingId)
    : null;
  const editVisibleDesigns = useMemo(() => {
    const filteredIds = new Set(filteredDesigns.map((design) => design.id));
    const localDrafts = designs.filter((design) => isLocalId(design.id) && !filteredIds.has(design.id));
    return filteredDesigns.length > 0 ? [...filteredDesigns, ...localDrafts] : designs;
  }, [designs, filteredDesigns]);
  const activeEditIndex = editingId && editingId !== "new"
    ? editVisibleDesigns.findIndex((design) => design.id === editingId)
    : -1;
  const editingImage = useMemo(() => {
    if (isPreviewCleared) return null;
    if (editingDesign && isLocalId(editingDesign.id)) {
      const previewUrl = getLocalDraftPreviewUrl(editingDesign) || editingDesign.cdn_image_url || editingDesign.thumbnail_url || editingDesign.image_url;
      return previewUrl ? { previewUrl } : null;
    }
    if (replacementPreviewUrl) return { previewUrl: replacementPreviewUrl };
    if (editingDesign?.cdn_image_url || editingDesign?.thumbnail_url || editingDesign?.image_url) {
      return { previewUrl: editingDesign.cdn_image_url || editingDesign.image_url || editingDesign.thumbnail_url };
    }
    return editingDesign ? findImageForDesign(editingDesign, uploadedImages) : null;
  }, [editingDesign, uploadedImages, replacementPreviewUrl, isPreviewCleared]);
  const formStickerEnabled = form.stickers_color_enabled === "On";
  const formStickerColor = validHexColor(form.sticker_color);
  const copyLinkRaw = String(form.copy_link || "").trim();
  const lockedTitle = isWorkspaceLocked ? PREMIUM_LOCK_MESSAGE : undefined;
  const lockedButtonClass = isWorkspaceLocked ? " pp-locked-action" : "";
  const copyLinkInvalid = copyLinkRaw.length > 0 && !isRedbubbleCopyLink(copyLinkRaw);
  const canUpdateDesign =
    Boolean(form.title.trim()) &&
    Boolean(form.main_tag.trim()) &&
    Boolean(form.supporting_tags.trim()) &&
    Boolean(form.description.trim()) &&
    isRedbubbleCopyLink(copyLinkRaw);
  const selectedCreateImages = createImageIds.map((imageId) => getCreateImageById(imageId)).filter(Boolean);
  const activeCreateImage = selectedCreateImages[activeCreateIndex] || selectedCreateImages[0] || null;
  const activeCreateImagePreview = useMemo(() => {
    if (!activeCreateImage) return null;
    if (createImageReplacements[activeCreateImage.id]) {
      return createImageReplacements[activeCreateImage.id].previewUrl;
    }
    if (clearedCreateImageIds.has(activeCreateImage.id)) {
      return null;
    }
    return activeCreateImage.previewUrl;
  }, [activeCreateImage, createImageReplacements, clearedCreateImageIds]);
  const activeCreateDraft = activeCreateImage
    ? createDrafts[activeCreateImage.id] || makeCreateDraft(activeCreateImage)
    : makeCreateDraft(null);
  useEffect(() => {
    activeCreateAiDesignIdRef.current = activeCreateImage?.id || "";
  }, [activeCreateImage?.id]);
  useEffect(() => {
    activeEditAiDesignIdRef.current = editingDesign?.id || "";
  }, [editingDesign?.id]);
  const [pastedLink, setPastedLink] = useState("");
  const creating = editingId === "new";
  const linkCount = creating ? createImageIds.length : designs.length;
  const firstDesign = creating ? activeCreateIndex === 0 : activeEditIndex === 0;
  const linkValue = creating ? activeCreateDraft.copy_link : form.copy_link;
  useEffect(() => {
    setPastedLink("");
  }, [editingId, activeCreateImage?.id, linkCount]);

  function changeCopyLink(value) {
    setPastedLink("");
    if (creating) updateCreateDraft("copy_link", value);
    else updateForm("copy_link", value);
  }

  function pasteCopyLink(event) {
    const link = event.clipboardData.getData("text/plain").trim();
    if (!firstDesign || linkCount < 2 || !isRedbubbleCopyLink(link)) return;
    event.preventDefault();
    changeCopyLink(link);
    setPastedLink(link);
  }

  function applyPastedLink() {
    if (!requireUnlocked() || !pastedLink || pastedLink !== linkValue) return;
    if (creating) {
      setCreateDrafts(current => {
        const next = { ...current };
        for (const id of createImageIds) {
          const draft = current[id] || makeCreateDraft(getCreateImageById(id));
          next[id] = { ...draft, copy_link: pastedLink };
        }
        return next;
      });
    } else {
      onDesignsChange(current => current.map(design => ({ ...design, copy_link: pastedLink })));
    }
    markDirty();
    setPastedLink("");
    showToast(creating ? `Link applied to ${linkCount} drafts.` : "Link applied. Use Save All Designs to save the changes.");
  }

  const linkPrompt = firstDesign && pastedLink && pastedLink === linkValue && linkCount > 1 && (
    <div className="edit-grid-wide rb-link-prompt" role="group" aria-label="Apply copy link"
      onKeyDown={event => { if (event.key === "Escape") setPastedLink(""); }}>
      <span role="status">Do you want to apply this link to all designs?</span>
      <div>
        <button type="button" onClick={() => setPastedLink("")}>Just this one</button>
        <button type="button" className="rb-apply-link" onClick={applyPastedLink}>Apply to all ({linkCount})</button>
      </div>
    </div>
  );

  const activeStickerEnabled = activeCreateDraft.stickers_color_enabled === "On";
  const activeStickerColor = validHexColor(activeCreateDraft.sticker_color);
  const completedCreateCount = selectedCreateImages.filter((image) => {
    return Boolean(image);
  }).length;

  function getStickerConfig(draft) {
    return {
      sticker_color: validHexColor(draft.sticker_color),
      stickers_color_enabled: draft.stickers_color_enabled === "On" ? "On" : "Off"
    };
  }

  function copyStickerConfig() {
    setCopiedStickerConfig(getStickerConfig(activeCreateDraft));
    setOpenCreateMenu(null);
  }

  function pasteStickerConfigToCurrent() {
    if (!requireUnlocked()) return;
    if (!copiedStickerConfig || !activeCreateImage) return;
    updateCreateDraft("sticker_color", copiedStickerConfig.sticker_color);
    updateCreateDraft("stickers_color_enabled", copiedStickerConfig.stickers_color_enabled);
    setOpenCreateMenu(null);
  }

  function pasteStickerConfigToAll() {
    if (!requireUnlocked()) return;
    if (!copiedStickerConfig) return;
    setCreateDrafts((currentDrafts) => {
      const nextDrafts = { ...currentDrafts };
      selectedCreateImages.forEach((image) => {
        nextDrafts[image.id] = {
          ...(nextDrafts[image.id] || makeCreateDraft(image)),
          ...copiedStickerConfig
        };
      });
      return nextDrafts;
    });
    setOpenCreateMenu(null);
  }

  // ── Edit-mode helpers (navigate between designs + copy/paste sticker) ──
  function moveEditingIndex(direction) {
    if (!editingId || editingId === "new") return;
    if (editVisibleDesigns.length === 0) return;
    const currentIndex = editVisibleDesigns.findIndex((d) => d.id === editingId);
    if (currentIndex === -1) return;
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= editVisibleDesigns.length) return;
    const nextDesign = editVisibleDesigns[nextIndex];
    if (nextDesign) {
      persistEditingForm();
      startEdit(nextDesign);
      setOpenEditMenu(null);
    }
  }

  function copyEditStickerConfig() {
    setCopiedStickerConfig({
      sticker_color: validHexColor(form.sticker_color),
      stickers_color_enabled: form.stickers_color_enabled === "On" ? "On" : "Off"
    });
    setOpenEditMenu(null);
  }

  function pasteEditStickerConfigToCurrent() {
    if (!requireUnlocked()) return;
    if (!copiedStickerConfig) return;
    updateForm("sticker_color", copiedStickerConfig.sticker_color);
    updateForm("stickers_color_enabled", copiedStickerConfig.stickers_color_enabled);
    setOpenEditMenu(null);
  }

  async function pasteEditStickerConfigToAll() {
    if (!requireUnlocked()) return;
    if (!copiedStickerConfig) return;
    try {
      const updates = await Promise.all(
        designs.map(async (design) => {
          const updated = await updateDesign(design.id, {
            sticker_color: copiedStickerConfig.sticker_color,
            stickers_color_enabled: copiedStickerConfig.stickers_color_enabled
          });
          return { id: design.id, updated };
        })
      );
      const byId = new Map(updates.map((u) => [u.id, u.updated]));
      onDesignsChange(designs.map((d) => ({ ...d, ...(byId.get(d.id) || {}) })));
      if (editingId && editingId !== "new") {
        updateForm("sticker_color", copiedStickerConfig.sticker_color);
        updateForm("stickers_color_enabled", copiedStickerConfig.stickers_color_enabled);
      }
      await refreshAfterMutation();
    } catch (error) {
      console.error("[PodPilot] Paste sticker config to all failed", error);
    } finally {
      setOpenEditMenu(null);
    }
  }

  function handleStickerColorToggle(checked) {
    updateCreateDraft("stickers_color_enabled", checked ? "On" : "Off");
    if (checked && !activeCreateDraft.sticker_color) {
      updateCreateDraft("sticker_color", "#000000");
    }
  }

  if (editorMode && editingId === "new") {
    return (
      <section className="workflow-panel manager-panel create-page pp-unified-design-editor">
        {createImageIds.length === 0 && <div className="create-page-header"><button type="button" className="secondary-button icon-only-button editor-back-icon" onClick={onBackToDesigns} aria-label="Back to Designs" title="Back to Designs"><Icon name="arrowLeft" /></button></div>}

        {toast && createPortal(
          <div className={`tp-toast tp-toast-${toast.type}`}>{toast.msg}</div>,
          document.body
        )}
        {showBatchProgressModal && (
          <ListingBatchDialog
            running={isGeneratingAll}
            index={generatingAllIndex}
            total={generatingAllTotal}
            retrySeconds={aiRetrySeconds}
            items={batchItems}
            error={generatingAllError}
            onStop={() => {
              stopGeneratingAllRef.current = true;
              setIsGeneratingAll(false);
              setBatchItems(current => current.map(item => item.status === 'pending' || item.status === 'generating' ? { ...item, status: 'failed', error: 'Canceled by user.' } : item));
              setGeneratingAllError("Generation stopped by user.");
            }}
            onClose={() => {
              setShowBatchProgressModal(false);
              setGeneratingAllError("");
              setBatchItems([]);
            }}
          />
        )}
        <CopyrightRiskModal
          open={riskModalOpen}
          loading={riskLoading}
          error={riskError}
          result={riskResult}
          onClose={closeRiskModal}
        />
        <TrademarkModal
          open={trademarkModalOpen}
          loading={trademarkLoading}
          error={trademarkError}
          results={trademarkResults}
          phrase={trademarkPhrase}
          onClose={() => setTrademarkModalOpen(false)}
        />

        {createImageIds.length === 0 ? (
          <CreateImageDropzone maxDesigns={MAX_CREATE_DESIGNS} dropzone={createDropzone} uploading={isCreateUploading} error={createUploadError} />
        ) : (
          <form className="create-config-form" noValidate onSubmit={saveCreatedDesigns}>
            <div className="create-command-bar">
              <button type="button" className="secondary-button icon-only-button editor-back-icon" onClick={onBackToDesigns} aria-label="Back to Designs" title="Back to Designs"><Icon name="arrowLeft" /></button>
              <div className="create-nav-buttons">
                <button type="button" className="secondary-button icon-only-button" onClick={() => moveCreateIndex(-1)} aria-label="Previous design">
                  <Icon name="chevronLeft" />
                </button>
                <button type="button" className="secondary-button icon-only-button" onClick={() => moveCreateIndex(1)} aria-label="Next design">
                  <Icon name="chevronRight" />
                </button>
                <button type="button" className="secondary-button icon-only-button" onClick={handleAddLocalDesignDraft} aria-label="Add design" title="Add design">
                  <Icon name="upload" />
                </button>
              </div>
              {selectedCreateImages.length > 1 ? (
                <div className="toolbar-menu-wrap tp-ai-generate-menu">
                  <button
                    type="button"
                    className="secondary-button ai-generate-button"
                    onClick={() => { setOpenCreateMenu((current) => (current === "ai" ? null : "ai")); }}
                    disabled={isAiGenerating || isGeneratingAll}
                    aria-haspopup="menu"
                    aria-expanded={openCreateMenu === "ai"}
                  >
                    {isAiGenerating || isGeneratingAll ? (
                      <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
                    ) : (
                      <Icon name="sparkles" />
                    )}
                    <span>{isAiGenerating || isGeneratingAll ? "Generating..." : "AI Listing"}</span>
                    <Icon name="chevronDown" />
                  </button>
                  {openCreateMenu === "ai" && (
                    <div className="toolbar-dropdown tp-ai-generate-dropdown" role="menu" style={{ minWidth: "220px" }}>
                      <button type="button" onClick={() => { setOpenCreateMenu(null); handleCreateAiGenerate(); }} role="menuitem">
                        <Icon name="sparkles" />
                        <span>Generate current design</span>
                      </button>
                      <button type="button" onClick={() => { setOpenCreateMenu(null); handleGenerateForAllCreate(); }} role="menuitem">
                        <Icon name="sparkles" />
                        <span>Generate for all designs</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="secondary-button ai-generate-button"
                  onClick={handleCreateAiGenerate}
                  disabled={isAiGenerating || isGeneratingAll || !activeCreateImage}
                >
                  {isAiGenerating ? (
                    <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
                  ) : (
                    <Icon name="sparkles" />
                  )}
                  <span>{isAiGenerating ? "Generating..." : "AI Listing"}</span>
                </button>
              )}
              <button
                type="button"
                className="secondary-button ai-generate-button"
                onClick={handleCreateRiskCheck}
                disabled={riskLoading || !activeCreateImage}
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                {riskLoading ? (
                  <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
                ) : (
                  <ShieldCheck size={20} />
                )}
                <span>{riskLoading ? "Checking..." : "AI Copyright Check"}</span>
              </button>
              <div className="toolbar-menu-wrap">
                <button
                  type="button"
                  className={`secondary-button${trademarkResults.some((r) => (r.matches || []).length > 0) ? " tp-toolbar-btn-danger" : ""}`}
                  onClick={() => setOpenCreateMenu((current) => (current === "trademark" ? null : "trademark"))}
                  disabled={trademarkLoading || !activeCreateImage}
                  aria-haspopup="menu"
                  aria-expanded={openCreateMenu === "trademark"}
                  style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                  {trademarkLoading ? (
                    <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
                  ) : (
                    <IconShieldSearch size={20} stroke={2} />
                  )}
                  <span>{trademarkLoading ? "Checking..." : "Check Trademark"}</span>
                  <Icon name="chevronDown" />
                </button>
                {openCreateMenu === "trademark" && (
                  <div className="toolbar-dropdown" role="menu" style={{ minWidth: "220px" }}>
                    <button type="button" onClick={handleCreateTrademarkCurrent} role="menuitem">
                      <span>Check this design (TM)</span>
                    </button>
                    <button type="button" onClick={handleCreateTrademarkAll} role="menuitem" disabled={selectedCreateImages.length === 0}>
                      <span>Check all designs (TM)</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="toolbar-menu-wrap">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setOpenCreateMenu((current) => (current === "copy" ? null : "copy"))}
                >
                  <Icon name="copy" />
                  <span>Copy</span>
                  <Icon name="chevronDown" />
                </button>
                {openCreateMenu === "copy" && (
                  <div className="toolbar-dropdown" role="menu">
                    <button type="button" onClick={copyStickerConfig} role="menuitem">
                      <Icon name="copy" />
                      <span>Copy Sticker Config</span>
                    </button>
                  </div>
                )}
              </div>
              <div className="toolbar-menu-wrap">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={!copiedStickerConfig}
                  onClick={() => setOpenCreateMenu((current) => (current === "paste" ? null : "paste"))}
                >
                  <Icon name="file" />
                  <span>Paste</span>
                  <Icon name="chevronDown" />
                </button>
                {openCreateMenu === "paste" && (
                  <div className="toolbar-dropdown" role="menu">
                    <button type="button" onClick={pasteStickerConfigToCurrent} role="menuitem">
                      <Icon name="file" />
                      <span>Paste to Current Design</span>
                    </button>
                    <button type="button" onClick={pasteStickerConfigToAll} role="menuitem">
                      <Icon name="file" />
                      <span>Paste to All Designs</span>
                    </button>
                  </div>
                )}
              </div>
              <span className="create-command-spacer" />
              <button type="button" className="secondary-button icon-only-button" onClick={onBackToDesigns} aria-label="Close editor">
                <Icon name="x" />
              </button>
              <LoadingButton
                type="submit"
                className="primary-button design-save-all"
                disabled={selectedCreateImages.length === 0}
                loading={isSavingCreated}
                loadingText="Saving all designs..."
              >
                <span>Save all designs</span><span className="design-save-count">{selectedCreateImages.length}</span>
              </LoadingButton>
            </div>

            {activeCreateImage ? (
              <div className="create-config-card">
                <div className="create-config-card-heading">
                  <h3 style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                    Design Configuration
                    <span className="image-quality-info-tooltip-container">
                      <Info className="image-quality-info-icon" size={16} />
                      <span className="image-quality-info-tooltip-text">
                        Fast preview only. Upload uses your original image quality.
                      </span>
                    </span>
                  </h3>
                  <button
                    type="button"
                    className="local-design-remove-button local-design-remove-button-header"
                    onClick={() => removeCreateDesignLocally(activeCreateImage.id)}
                    aria-label="Discard unsaved design"
                    title="Discard unsaved design"
                  >
                    <Icon name="x" />
                  </button>
                </div>
                <div className="create-editor create-editor-polished">
                  <aside className="create-left-column">
                    <input
                      ref={createReplacementInputRef}
                      type="file"
                      accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                      style={{ display: "none" }}
                      onChange={handleCreateReplacementFileChange}
                    />
                    {activeCreateImagePreview ? (
                      <div
                        className="create-preview create-sticker-preview"
                        style={{ "--sticker-preview-color": activeStickerEnabled ? activeStickerColor : "#7d7d7d", position: 'relative' }}
                      >
                        <CachedThumbnail
                          design={{ id: activeCreateImage.id, image_r2_key: activeCreateImage.imagePath || activeCreateImage.image_r2_key }}
                          userId={userId}
                          cacheVariant="preview"
                          cacheR2Key={activeCreateImage.imagePath || activeCreateImage.image_r2_key}
                          src={activeCreateImagePreview}
                          alt={activeCreateImage.name}
                        />
                        <button
                          type="button"
                          className="design-preview-remove"
                          onClick={(event) => {
                            event.stopPropagation();
                            clearCreatePreview(activeCreateImage.id);
                          }}
                          aria-label="Clear design preview"
                          title="Change design image"
                        >
                          <Icon name="x" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="design-upload-placeholder"
                        onClick={() => createReplacementInputRef.current?.click()}
                      >
                        <span className="design-upload-placeholder-icon"><Icon name="upload" /></span>
                        <strong>Upload replacement design</strong>
                        <small>PNG or JPEG only</small>
                      </button>
                    )}
                    <label className="toggle-card">
                      <span>
                        <strong>Enable Sticker Color</strong>
                        <small>Enable color selection for stickers</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={activeStickerEnabled}
                        onChange={(event) => handleStickerColorToggle(event.target.checked)}
                      />
                    </label>
                    {activeStickerEnabled && (
                      <div className="sticker-color-card">
                        <span>Sticker Color:</span>
                        <strong className="sticker-color-swatch" style={{ background: activeStickerColor }} />
                        <input
                          type="color"
                          value={activeStickerColor}
                          onChange={(event) => updateCreateDraft("sticker_color", event.target.value.toUpperCase())}
                          aria-label="Choose sticker color"
                        />
                        <input
                          type="text"
                          value={activeCreateDraft.sticker_color || activeStickerColor}
                          onChange={(event) => updateCreateDraft("sticker_color", normalizeHexTyping(event.target.value))}
                          onBlur={() => updateCreateDraft("sticker_color", activeStickerColor)}
                          aria-label="Sticker color hex code"
                        />
                      </div>
                    )}
                  </aside>

                  <div className="edit-grid create-meta-grid">
                    <TrademarkReview results={trademarkResults} designId={activeCreateImage?.id} openReport={() => setTrademarkModalOpen(true)} />
                    <label>
                      Design Title *
                      <textarea
                        value={activeCreateDraft.title}
                        onChange={(event) => updateCreateDraft("title", event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Main Tag *
                      <textarea
                        value={splitTagDraft(activeCreateDraft.tags).main}
                        onChange={(event) => {
                          updateCreateDraft("tags", joinTagDraft(event.target.value, splitTagDraft(activeCreateDraft.tags).supporting));
                        }}
                        placeholder="Enter main tag (e.g., cat lover)"
                        required
                      />
                    </label>
                    <label>
                      Supporting Tags *
                      <textarea
                        value={splitTagDraft(activeCreateDraft.tags).supporting}
                        onChange={(event) => {
                          updateCreateDraft("tags", joinTagDraft(splitTagDraft(activeCreateDraft.tags).main, event.target.value));
                        }}
                        placeholder="Enter supporting tags separated by commas"
                        required
                      />
                    </label>
                    <label>
                      Description *
                      <textarea
                        value={activeCreateDraft.description}
                        onChange={(event) => updateCreateDraft("description", event.target.value)}
                        placeholder="Enter design description"
                        required
                      />
                    </label>
                    <label className="edit-grid-wide copy-link-field">
                      Copy Link *
                      <div className="copy-link-row">
                        <input
                          type="url"
                          value={activeCreateDraft.copy_link}
                          onPaste={pasteCopyLink}
                          onChange={event => changeCopyLink(event.target.value)}
                          placeholder="https://www.redbubble.com/portfolio/images/123456789-design-name/duplicate"
                          required
                        />
                        <button type="button" className="copy-link-open" aria-label="Open copy link"
                          disabled={!isRedbubbleCopyLink(activeCreateDraft.copy_link)}
                          onClick={() => window.open(activeCreateDraft.copy_link.trim(), "_blank", "noopener,noreferrer")}>
                          <Icon name="link" />
                        </button>
                      </div>
                    </label>
                    {linkPrompt}
                  </div>
                </div>
              </div>
            ) : (
              <div className="empty-state create-empty-state">
                <strong>No images selected</strong>
                <span>Choose one or more uploaded images.</span>
              </div>
            )}

            {createUploadError && <div className="alert alert-error">{createUploadError}</div>}
            {createError && <div className="alert alert-error">{createError}</div>}
          </form>
        )}
        <SavingOverlay
          show={isSavingCreated}
          onCancel={() => {
            stopCreateRef.current = true;
            setSaveProgress((current) => ({ ...current, stopping: true }));
          }}
          message={`Saving ${selectedCreateImages.length || createImageIds.length} Redbubble design${(selectedCreateImages.length || createImageIds.length) === 1 ? "" : "s"}...`}
          subtext="Uploading image files and creating your Redbubble design records. Please keep this page open."
          progress={saveProgress}
        />
      </section>
    );
  }

  if (editorMode && editingId && editingId !== "new") {
    return (
      <section className="workflow-panel manager-panel edit-page redbubble-edit-page pp-unified-design-editor">
        <div className="create-page-header">
          <div>
            <button type="button" className="secondary-button icon-only-button editor-back-icon" onClick={onBackToDesigns} aria-label="Back to Designs" title="Back to Designs"><Icon name="arrowLeft" /></button>
          </div>
          <div className="edit-toolbar">
              <button type="button" className="secondary-button icon-only-button" onClick={handleAddLocalDesignDraftInEdit} aria-label="Add design" title="Add design">
                <Icon name="upload" />
              </button>
            <div className="create-nav-buttons">
              <button
                type="button"
                className="secondary-button icon-only-button"
                onClick={() => moveEditingIndex(-1)}
                disabled={activeEditIndex <= 0}
                aria-label="Previous design"
                title="Previous design"
              >
                <Icon name="chevronLeft" />
              </button>
              <div className="tp-dots">
                {editVisibleDesigns.map((design) => (
                  <span
                    key={design.id}
                    className={`tp-dot${design.id === editingId ? " active" : ""}`}
                    onClick={() => {
                      if (design.id === editingId) return;
                      persistEditingForm();
                      startEdit(design);
                      setOpenEditMenu(null);
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                className="secondary-button icon-only-button"
                onClick={() => moveEditingIndex(1)}
                disabled={activeEditIndex < 0 || activeEditIndex >= editVisibleDesigns.length - 1}
                aria-label="Next design"
                title="Next design"
              >
                <Icon name="chevronRight" />
              </button>
            </div>
            <button
              type="button"
              className="secondary-button ai-generate-button pp-stabilized-btn pp-ai-listing-btn"
              onClick={handleEditAiGenerate}
              disabled={isAiGenerating || !editingDesign?.id}
            >
              {isAiGenerating && aiTarget === "edit" ? (
                <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
              ) : (
                <Icon name="sparkles" />
              )}
              <span>{isAiGenerating && aiTarget === "edit" ? "Generating..." : "AI Listing"}</span>
            </button>
            <EditorDoctor design={editingDesign} userId={userId} form={form} marketplace="redbubble"
              disabled={isWorkspaceLocked || isAiGenerating || isGeneratingAll || riskLoading}
              unsavedImage={Boolean(pendingReplacementFile || isPreviewCleared)}
              update={patch => { markDirty(); setForm(current => ({...current,...patch})); }}/>
            <button
              type="button"
              className="secondary-button ai-generate-button pp-stabilized-btn pp-ai-check-btn"
              onClick={handleEditRiskCheck}
              disabled={riskLoading || !editingDesign?.id}
            >
              {riskLoading ? (
                <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
              ) : (
                <ShieldCheck size={20} />
              )}
              <span>{riskLoading ? "Checking..." : "AI Copyright Check"}</span>
            </button>
            <div className="toolbar-menu-wrap">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setOpenEditMenu((current) => (current === "copy" ? null : "copy"))}
              >
                <Icon name="copy" />
                <span>Copy</span>
                <Icon name="chevronDown" />
              </button>
              {openEditMenu === "copy" && (
                <div className="toolbar-dropdown" role="menu">
                  <button type="button" onClick={copyEditStickerConfig} role="menuitem">
                    <Icon name="copy" />
                    <span>Copy Sticker Config</span>
                  </button>
                </div>
              )}
            </div>
            <div className="toolbar-menu-wrap">
              <button
                type="button"
                className="secondary-button"
                disabled={!copiedStickerConfig}
                onClick={() => setOpenEditMenu((current) => (current === "paste" ? null : "paste"))}
              >
                <Icon name="file" />
                <span>Paste</span>
                <Icon name="chevronDown" />
              </button>
              {openEditMenu === "paste" && (
                <div className="toolbar-dropdown" role="menu">
                  <button type="button" onClick={pasteEditStickerConfigToCurrent} role="menuitem">
                    <Icon name="file" />
                    <span>Paste to Current Design</span>
                  </button>
                  <button type="button" onClick={pasteEditStickerConfigToAll} role="menuitem">
                    <Icon name="file" />
                    <span>Paste to All Designs</span>
                  </button>
                </div>
              )}
            </div>
            <div className="toolbar-menu-wrap">
              <button
                type="button"
                className={`secondary-button pp-stabilized-btn pp-trademark-btn${trademarkResults.some((r) => (r.matches || []).length > 0) ? " tp-toolbar-btn-danger" : ""}`}
                onClick={() => setOpenEditMenu((current) => (current === "trademark" ? null : "trademark"))}
                disabled={trademarkLoading}
                aria-haspopup="menu"
                aria-expanded={openEditMenu === "trademark"}
              >
                {trademarkLoading ? (
                  <span className="pp-spinner pp-spinner-sm pp-spinner-on-button" />
                ) : (
                  <IconShieldSearch size={20} stroke={2} />
                )}
                <span>{trademarkLoading ? "Checking..." : "Check Trademark"}</span>
                <Icon name="chevronDown" />
              </button>
              {openEditMenu === "trademark" && (
                <div className="toolbar-dropdown" role="menu">
                  <button type="button" onClick={handleTrademarkCurrent} role="menuitem">
                    <span>Check this design (TM)</span>
                  </button>
                  <button type="button" onClick={handleTrademarkAll} role="menuitem">
                    <span>Check all designs (TM)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <TrademarkModal
          open={trademarkModalOpen}
          loading={trademarkLoading}
          error={trademarkError}
          results={trademarkResults}
          phrase={trademarkPhrase}
          onClose={() => setTrademarkModalOpen(false)}
        />
        <CopyrightRiskModal
          open={riskModalOpen}
          loading={riskLoading}
          error={riskError}
          result={riskResult}
          onClose={closeRiskModal}
        />
        {toast && createPortal(
          <div className={`tp-toast tp-toast-${toast.type}`}>{toast.msg}</div>,
          document.body
        )}

        <form className="edit-panel" onSubmit={saveDesign}>
          <div className="tp-editor-body rb-editor-body">
            <aside className="tp-preview">
              <div className="tp-preview-heading">
                <h2 style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  Design Configuration
                  <span className="image-quality-info-tooltip-container">
                    <Info className="image-quality-info-icon" size={16} />
                    <span className="image-quality-info-tooltip-text">
                      Fast preview only. Upload uses your original image quality.
                    </span>
                  </span>
                </h2>
              </div>
              <input
                ref={replacementInputRef}
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                style={{ display: "none" }}
                onChange={handleReplacementFileChange}
              />
              <div className="edit-preview-card">
                {editingImage ? (
                  <div className={`design-preview-frame${pendingReplacementFile ? " design-preview-pending" : ""}`}>
                    <CachedThumbnail
                      design={{ ...editingDesign, image_r2_key: editingDesign?.image_r2_key || editingImage.imagePath }}
                      userId={userId}
                      cacheVariant="preview"
                      cacheR2Key={editingDesign?.image_r2_key || editingImage.imagePath}
                      className={formStickerEnabled ? "edit-sticker-preview" : "edit-preview-image"}
                      style={formStickerEnabled ? { "--sticker-preview-color": formStickerColor } : undefined}
                      src={editingImage.previewUrl}
                      alt={editingDesign?.filename || form.title}
                    />
                    <button type="button" className="design-preview-remove" onClick={clearPreview} aria-label="Clear design preview">
                      <Icon name="x" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="design-upload-placeholder"
                    onClick={() => replacementInputRef.current?.click()}
                  >
                    <span className="design-upload-placeholder-icon"><Icon name="upload" /></span>
                    <strong>Upload replacement design</strong>
                    <small>PNG or JPEG only</small>
                  </button>
                )}
              </div>
              {imageReplacementError && <small className="design-image-error">{imageReplacementError}</small>}
            </aside>
            <div className="tp-settings">
              <div className="tp-tab-bar">
                {["Info", "Colors"].map(tab => (
                  <button type="button" key={tab} className={`tp-tab${editorTab === tab ? " active" : ""}`}
                    aria-pressed={editorTab === tab} onClick={() => setEditorTab(tab)}>
                    <Icon name={tab === "Info" ? "edit" : "palette"} />{tab}
                  </button>
                ))}
                <button
                  type="button"
                  className="local-design-remove-button local-design-remove-button-header"
                  onClick={deleteEditingDesign}
                  aria-label={isLocalId(editingDesign.id) ? "Discard draft" : "Delete design"}
                  title={isLocalId(editingDesign.id) ? "Discard draft" : "Delete design"}
                >
                  <Icon name={isLocalId(editingDesign.id) ? "x" : "trash"} />
                </button>
              </div>
              <div hidden={editorTab !== "Info"} onInvalidCapture={() => setEditorTab("Info")}>
                <div className="tp-info-tab">
                  <TrademarkReview results={trademarkResults} designId={editingId} openReport={() => setTrademarkModalOpen(true)} />
                  <label className="tp-field">
                    <span>Design Title <i className="req-asterisk" aria-hidden="true">*</i></span>
                    <input
                      type="text"
                      value={form.title}
                      onChange={(event) => updateForm("title", event.target.value)}
                      placeholder="Enter design title"
                      required
                    />
                  </label>
                  <label className="tp-field">
                    <span>Description <i className="req-asterisk" aria-hidden="true">*</i></span>
                    <textarea
                      value={form.description}
                      onChange={(event) => updateForm("description", event.target.value)}
                      rows={3}
                      placeholder="Enter design description"
                      required
                    />
                  </label>
                  <label className="tp-field">
                    <span>Main Tag <i className="req-asterisk" aria-hidden="true">*</i></span>
                    <input
                      type="text"
                      value={form.main_tag}
                      onChange={(event) => updateForm("main_tag", event.target.value)}
                      placeholder="Enter main tag (e.g., cat lover)"
                      required
                    />
                  </label>
                  <label className="tp-field">
                    <span>Supporting Tags <i className="req-asterisk" aria-hidden="true">*</i></span>
                    <textarea
                      value={form.supporting_tags}
                      onChange={(event) => updateForm("supporting_tags", event.target.value)}
                      rows={1}
                      placeholder="Enter supporting tags separated by commas"
                      required
                    />
                  </label>
                  <label className="tp-field rb-copy-link">
                    <span className="copy-link-label">
                      Copy Link <span className="req-asterisk">*</span>
                      <a
                        href="/guides/podpilot-redbubble-copy-link-guide.pdf"
                        target="_blank"
                        rel="noreferrer noopener"
                        className="copy-link-help"
                        title="Setup guide"
                      >
                        <span className="copy-link-help-icon">?</span> Setup guide (PDF)
                      </a>
                    </span>
                    <div className="copy-link-row">
                      <input
                        type="url"
                        value={form.copy_link}
                        onPaste={pasteCopyLink}
                        onChange={event => changeCopyLink(event.target.value)}
                        placeholder="https://www.redbubble.com/portfolio/images/123456789-design-name/duplicate"
                        className={copyLinkInvalid ? "field-invalid" : undefined}
                        aria-invalid={copyLinkInvalid || undefined}
                        required
                      />
                      <button
                        type="button"
                        className="copy-link-open"
                        onClick={() => form.copy_link && window.open(form.copy_link, "_blank", "noreferrer")}
                        disabled={!form.copy_link || copyLinkInvalid}
                        aria-label="Open copy link"
                        title="Open copy link"
                      >
                        <Icon name="link" />
                      </button>
                    </div>
                    {copyLinkInvalid && (
                      <small className="field-error">Enter a Redbubble design link from your portfolio or works page.</small>
                    )}
                    <small className="form-hint">Use Save All Designs to save changes across designs.</small>
                  </label>
                  {linkPrompt}
                </div>
              </div>
              <div hidden={editorTab !== "Colors"}>
                <label className="toggle-card">
                  <span>
                    <strong>Enable Sticker Color</strong>
                    <small>Enable color selection for stickers</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={formStickerEnabled}
                    onChange={(event) => {
                      updateForm("stickers_color_enabled", event.target.checked ? "On" : "Off");
                      if (event.target.checked && !form.sticker_color) {
                        updateForm("sticker_color", "#000000");
                      }
                    }}
                  />
                </label>
                {formStickerEnabled && (
                  <div className="sticker-color-card">
                    <span>Sticker Color:</span>
                    <strong className="sticker-color-swatch" style={{ background: formStickerColor }} />
                    <input
                      type="color"
                      value={formStickerColor}
                      onChange={(event) => updateForm("sticker_color", event.target.value.toUpperCase())}
                      aria-label="Choose sticker color"
                    />
                    <input
                      type="text"
                      value={form.sticker_color || formStickerColor}
                      onChange={(event) => updateForm("sticker_color", normalizeHexTyping(event.target.value))}
                      onBlur={() => updateForm("sticker_color", formStickerColor)}
                      aria-label="Sticker color hex code"
                    />
                  </div>
                )}
                </div>
            </div>
          </div>
          <div className="edit-actions tp-editor-footer">
            <button type="button" className="secondary-button" onClick={cancelEdit} disabled={isSavingDesign || isSavingAllCopyLinks}>
              Cancel
            </button>
            <LoadingButton
              type="submit"
              className="primary-button"
              disabled={!canUpdateDesign || isSavingAllCopyLinks}
              loading={isSavingDesign}
              loadingText="Saving Current..."
              title={!canUpdateDesign ? "Fill all required fields with a valid copy link" : undefined}
            >
              Save Current Design
            </LoadingButton>
            <LoadingButton
              type="button"
              className="primary-button design-save-all"
              onClick={saveAllDesigns}
              disabled={!canUpdateDesign || designs.length === 0 || isSavingDesign}
              loading={isSavingAllCopyLinks}
              loadingText="Saving All..."
              title={!canUpdateDesign ? "Fill all required fields with a valid copy link" : "Save all Redbubble designs"}
            >
              Save All Designs
            </LoadingButton>
          </div>
        </form>
        <SavingOverlay
          show={isSavingDesign || isSavingAllCopyLinks}
          message={isSavingAllCopyLinks ? "Saving all Redbubble designs..." : "Saving Redbubble design..."}
          subtext={isSavingAllCopyLinks ? "Saving each design with its own copy link. Please keep this page open." : "Updating your design metadata and image changes. Please keep this page open."}
          progress={saveProgress}
        />
      </section>
    );
  }

  return (
    <section className="workflow-panel manager-panel marketplace-manager redbubble-manager">
      {toast && createPortal(
          <div className={`tp-toast tp-toast-${toast.type}`}>{toast.msg}</div>,
          document.body
        )}
      <div className="manager-header">
        <div>
          <span className="marketplace-kicker">Active automation workspace</span>
          <h2>Redbubble Upload Designs</h2>
          <p>Manage titles, tags, copy links, images, and queue readiness in one place.</p>
        </div>
        <div className="manager-actions">
          <button type="button" className="secondary-button" onClick={onImportClick}>
            <Icon name="import" />
            <span>Import</span>
          </button>
          <div className="manager-refresh-action">
            <button
              type="button"
              className="secondary-button"
              onClick={onRefreshFromBackend}
              disabled={isLoading}
              aria-describedby="redbubble-refresh-hint"
            >
              <Icon name="refresh" />
              <span>{isLoading ? "Updating..." : "Refresh"}</span>
            </button>
            <span id="redbubble-refresh-hint" className="manager-refresh-tooltip" role="tooltip">
              Click if you can&apos;t see your uploaded designs
            </span>
          </div>
          <button type="button" className="primary-button" onClick={startAdd}>
            <Icon name="add" />
            <span>Add New</span>
          </button>
        </div>
      </div>

      {filterNotice && (
        <div className="manager-filter-notice" role="status">
          <span>{filterNotice}</span>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setPage(1);
              setFilterNotice("");
            }}
          >
            Clear search
          </button>
        </div>
      )}

      {editingId === "new" && typeof onEditorOpen !== "function" && (
        <form className="edit-panel create-panel" onSubmit={saveCreatedDesigns}>
          <div className="edit-panel-heading">
            <div>
              <h3>Create Redbubble Designs</h3>
              <span className="form-hint">
                Add images first, then fill listing fields manually or use AI Listing.
              </span>
            </div>
            <button type="button" className="icon-button" onClick={cancelEdit} aria-label="Close editor">
              <Icon name="x" />
            </button>
          </div>

          {uploadedImages.length === 0 ? (
            <div className="empty-state create-empty-state">
              <strong>Upload images first</strong>
              <span>Add Design attaches images without generating listing text.</span>
              <button type="button" className="primary-button" onClick={onUploadImagesClick}>
                Upload Images
              </button>
            </div>
          ) : (
            <>
              <div className="create-image-picker">
                {uploadedImages.map((image) => (
                  <button
                    type="button"
                    key={image.id}
                    className={
                      createImageIds.includes(image.id)
                        ? "create-image-option create-image-option-active"
                        : "create-image-option"
                    }
                    onClick={() => toggleCreateImage(image)}
                  >
                    <div className="create-image-option-thumb-wrap">
                      <CachedThumbnail
                        design={{ id: image.id, image_r2_key: image.imagePath || image.image_r2_key }}
                        userId={userId}
                        cacheVariant="preview"
                        cacheR2Key={image.imagePath || image.image_r2_key}
                        src={image.previewUrl}
                        alt={image.name}
                      />
                    </div>
                    <span>{image.name}</span>
                  </button>
                ))}
              </div>

              {activeCreateImage ? (
                <>
                  <div className="create-switcher">
                      <button type="button" className="secondary-button icon-only-button" onClick={() => moveCreateIndex(-1)} aria-label="Previous design">
                        <Icon name="chevronLeft" />
                      </button>
                    <div>
                      <strong>{activeCreateImage.name}</strong>
                      <span>
                        {activeCreateIndex + 1} / {selectedCreateImages.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="local-design-remove-button local-design-remove-button-inline"
                      onClick={() => removeCreateDesignLocally(activeCreateImage.id)}
                      aria-label="Discard unsaved design"
                      title="Discard unsaved design"
                    >
                      <Icon name="x" />
                    </button>
                      <button type="button" className="secondary-button icon-only-button" onClick={() => moveCreateIndex(1)} aria-label="Next design">
                        <Icon name="chevronRight" />
                      </button>
                  </div>

                  <div className="create-editor">
                    <div className="create-preview">
                      <CachedThumbnail
                        design={{ id: activeCreateImage.id, image_r2_key: activeCreateImage.imagePath || activeCreateImage.image_r2_key }}
                        userId={userId}
                        cacheVariant="preview"
                        cacheR2Key={activeCreateImage.imagePath || activeCreateImage.image_r2_key}
                        src={activeCreateImage.previewUrl}
                        alt={activeCreateImage.name}
                      />
                      <button
                        type="button"
                        className="design-preview-remove"
                        onClick={(event) => {
                          event.stopPropagation();
                          clearCreatePreview(activeCreateImage.id);
                        }}
                        aria-label="Clear design preview"
                        title="Change design image"
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                    <div className="edit-grid">
                      <label>
                        Tags
                        <input
                          value={activeCreateDraft.tags}
                          onChange={(event) => updateCreateDraft("tags", event.target.value)}
                          placeholder="Funny,Bowling,sport,dad,boy"
                          required
                        />
                      </label>
                      <label>
                        Design Title
                        <input
                          value={activeCreateDraft.title}
                          onChange={(event) => updateCreateDraft("title", event.target.value)}
                          required
                        />
                      </label>
                      <label>
                        Copy Link
                        <input
                          type="url"
                          value={activeCreateDraft.copy_link}
                          onPaste={pasteCopyLink}
                          onChange={event => changeCopyLink(event.target.value)}
                          placeholder="https://www.redbubble.com/portfolio/images/.../duplicate"
                          required
                        />
                      </label>
                      {linkPrompt}
                      <label className="edit-grid-wide">
                        Description
                        <textarea
                          value={activeCreateDraft.description}
                          onChange={(event) => updateCreateDraft("description", event.target.value)}
                          rows={4}
                          placeholder="Enter design description"
                          required
                        />
                      </label>
                    </div>
                  </div>
                </>
              ) : (
                <div className="empty-state create-empty-state">
                  <strong>No images selected</strong>
                  <span>Choose one or more uploaded images above.</span>
                </div>
              )}
            </>
          )}

          {createError && <div className="alert alert-error">{createError}</div>}

          <div className="edit-actions">
            <span className="form-hint">
              {completedCreateCount} of {selectedCreateImages.length} designs ready
            </span>
            <button type="button" className="secondary-button" onClick={cancelEdit}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={selectedCreateImages.length === 0}>
              <Icon name="file" />
              Create All Designs ({selectedCreateImages.length})
            </button>
          </div>
        </form>
      )}

      {editingId && editingId !== "new" && null}

      <div className="manager-toolbar">
        <label className="search-field">
          <span>Search title</span>
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
              setFilterNotice("");
            }}
            placeholder="Search title, filename, tags..."
          />
        </label>
        <div className="manager-toolbar-actions">
          {doctor.panel}
          {selectedIds.length > 0 && doctor.bulk(designs.filter(item=>selectedIds.includes(item.id)))}
          {selectedIds.length > 0 && (
            <LoadingButton
              type="button"
              className="copy-selected-button"
              onClick={() => setConfirmCopy({ count: selectedIds.length })}
              disabled={isCopyingSelected}
              loading={isCopyingSelected}
              loadingText="Copying..."
            >
              <span className="manager-bulk-action-label"><Icon name="copy" />Copy to TeePublic</span>
            </LoadingButton>
          )}
          <LoadingButton
            type="button"
            className="danger-button"
            onClick={() => setConfirmDelete({ type: 'many', count: selectedIds.length })}
            disabled={selectedIds.length === 0}
            loading={isDeletingMany}
            loadingText="Deleting..."
          >
            <span className="manager-bulk-action-label"><Icon name="trash" />Delete Selected</span>
          </LoadingButton>
        </div>
      </div>

      <div className="table-wrap manager-table-wrap">
        <table className="manager-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleVisibleSelection}
                  aria-label="Select visible designs"
                />
              </th>
              <th>Image</th>
              <th>Title & Details</th>
              <th>Tags</th>
              <th>Copy Link</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          {isLoading && designs.length === 0 ? (
            <TableSkeleton rows={4} columns={7} />
          ) : (
          <tbody>
            {visibleDesigns.map((design) => {
              const matchedImage = findImageForDesign(design, uploadedImages);
              const tags = tagList(design);
              const thumbnailSrc = design.cdn_image_url || design.thumbnail_url || matchedImage?.thumbnailUrl || design.image_url || matchedImage?.imageUrl || matchedImage?.previewUrl || "";
              const previewSrc = design.cdn_image_url || design.image_url || matchedImage?.imageUrl || matchedImage?.previewUrl || thumbnailSrc;
              const previewR2Key = design.image_r2_key || matchedImage?.imagePath || matchedImage?.image_r2_key || "";

              return (
                <tr key={design.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(design.id)}
                      onChange={() => toggleSelection(design.id)}
                      aria-label={`Select ${design.title || design.filename}`}
                    />
                  </td>
                  <td>
                    {thumbnailSrc ? (
                      <div className="table-thumb-wrap">
                        <CachedThumbnail
                          design={design}
                          userId={userId}
                          className="table-thumb"
                          src={thumbnailSrc}
                          alt={design.filename}
                        />
                        <div className="table-thumb-popover" role="tooltip" aria-hidden="true">
                          <CachedThumbnail
                            design={design}
                            userId={userId}
                            cacheVariant="preview"
                            cacheR2Key={previewR2Key}
                            src={previewSrc}
                            fallbackSrc={thumbnailSrc}
                            alt=""
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="table-thumb table-thumb-empty">{design.filename?.slice(0, 2) || "?"}</div>
                    )}
                  </td>
                  <td>
                    <strong className="table-title">{design.title || "Untitled design"}</strong>
                    {doctor.badge(design)}
                    <span className="table-subtext table-subtext-visible">{design.filename}</span>
                    <span className="clamp-text">{design.description || "No description"}</span>
                  </td>
                  <td>
                    <div className="tag-stack">
                      {design.main_tag && <span className="tag-chip tag-chip-main">{design.main_tag}</span>}
                      {String(design.supporting_tags || "")
                        .split(",")
                        .map((tag) => tag.trim())
                        .filter(Boolean)
                        .slice(0, 3)
                        .map((tag) => (
                          <span key={tag} className="tag-chip">
                            {tag}
                          </span>
                        ))}
                      {tags.length > 4 && <span className="tag-chip">+{tags.length - 4}</span>}
                    </div>
                  </td>
                  <td>
                    {isRedbubbleCopyLink(design.copy_link) ? (
                      <a href={design.copy_link} target="_blank" rel="noreferrer">
                        View Link
                      </a>
                    ) : (
                      <span className="muted-text">Missing</span>
                    )}
                  </td>
                  <td>
                    <div className="status-cell">
                      {(() => {
                        // Render whatever status the backend has for this row
                        // (driven by the extension's POST /designs/{id}/status).
                        // Fall back to "pending" → "Not uploaded" so legacy
                        // local-only rows still render the same as before.
                        const raw = String(design.status || "pending").toLowerCase();
                        const backendUploaded = raw === "uploaded" || Boolean(design.uploaded_at);
                        let label = "Not uploaded";
                        let cls = "status-pending";
                        if (backendUploaded || raw === "done") {
                          label = "Uploaded";
                          cls = "status-done";
                        } else if (raw === "error" || raw === "failed") {
                          label = "Failed";
                          cls = "status-error";
                        } else if (raw === "in_progress" || raw === "uploading") {
                          label = "Uploading...";
                          cls = "status-running";
                        }
                        console.info(
                          `[PodPilot][Redbubble] rendered design id=${design.id || design.design_id || ""} displayedStatus=${label}`,
                        );
                        return <span className={`status-badge ${cls}`}>{label}</span>;
                      })()}
                      <small>
                        {design.uploaded_at
                          ? new Date(design.uploaded_at).toLocaleDateString()
                          : formatToday()}
                      </small>
                    </div>
                  </td>
                  <td>
                    <div className="row-actions row-actions-menu">
                      <button
                        type="button"
                        className="icon-button action-menu-trigger"
                        onClick={() => setOpenActionId((currentId) => (currentId === design.id ? null : design.id))}
                        aria-label={`Open actions for ${design.title || design.filename}`}
                        aria-expanded={openActionId === design.id}
                      >
                        <Icon name="dots" />
                      </button>
                      {openActionId === design.id && (
                        <div className="action-menu" role="menu">
                          <button type="button" onClick={() => startEdit(design)} role="menuitem">
                            <Icon name="edit" />
                            <span>Edit</span>
                          </button>
                          <button type="button" className="action-menu-danger" onClick={() => { setOpenActionId(null); setConfirmDelete({ type: 'one', id: design.id, name: design.title || design.filename }); }} role="menuitem">
                            <Icon name="trash" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          )}
        </table>
      </div>

      {!isLoading && filteredDesigns.length === 0 && (
        <div className="empty-state">
          <strong>No designs found</strong>
          <span>Try adjusting your search or filters</span>
        </div>
      )}

      <div className="pagination-bar">
        <span>
          Showing {filteredDesigns.length === 0 ? 0 : (safePage - 1) * rowsPerPage + 1} to{" "}
          {Math.min(safePage * rowsPerPage, filteredDesigns.length)} of {filteredDesigns.length} entries
        </span>
        <label>
          Rows per page
          <select
            value={rowsPerPage}
            onChange={(event) => {
              setRowsPerPage(Number(event.target.value));
              setPage(1);
            }}
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
          </select>
        </label>
        <div className="pagination-buttons">
          <span>
            Page {safePage} of {totalPages}
          </span>
          <button type="button" className="secondary-button" onClick={() => setPage(safePage - 1)} disabled={safePage <= 1}>
            Previous
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= totalPages}
          >
            Next
          </button>
        </div>
      </div>

      {confirmCopy && createPortal(
        <div
          className="pp-modal-overlay"
          onClick={isCopyingSelected ? undefined : () => setConfirmCopy(null)}
        >
          <div className="pp-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3>Copy selected designs?</h3>
            <p>
              This will create new designs in TeePublic using the current image and listing data from the selected designs. The original designs will not be changed.
            </p>
            <div className="pp-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setConfirmCopy(null)} disabled={isCopyingSelected}>
                Cancel
              </button>
              <LoadingButton
                type="button"
                className="copy-selected-button"
                onClick={copySelectedToTeePublic}
                disabled={isCopyingSelected}
                loading={isCopyingSelected}
                loadingText="Copying..."
              >
                Copy designs
              </LoadingButton>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete confirmation modal */}
      {confirmDelete && createPortal(
        <div
          className="pp-modal-overlay"
          onClick={isDeleting ? undefined : () => {
            setDeleteProgress(null);
            setConfirmDelete(null);
          }}
        >
          {isDeleting || deleteProgress ? (
            <DeleteProgressModal
              progress={deleteProgress}
              onCancel={requestDeleteCancel}
              onClose={() => {
                if (deleteAutoCloseTimerRef.current) clearTimeout(deleteAutoCloseTimerRef.current);
                setIsDeleting(false);
                setDeleteProgress(null);
                setConfirmDelete(null);
              }}
              onRetry={async () => {
                const target = confirmDelete;
                deleteCancelRequestedRef.current = false;
                setIsDeleting(true);
                if (target.type === 'many') {
                  await deleteSelected();
                } else {
                  startDeleteProgress(1);
                  const result = await deleteDesign(target.id);
                  finishDeleteProgress(1, result?.deletedIds?.length || 0, result?.failedIds?.length || 0);
                }
                setIsDeleting(false);
              }}
            />
          ) : (
            <div className="pp-modal pp-modal-danger" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <h3>{confirmDelete.type === 'many' ? 'Delete selected designs?' : 'Delete this design?'}</h3>
              <p>
                {confirmDelete.type === 'many'
                  ? `Are you sure you want to delete ${confirmDelete.count} selected design${confirmDelete.count === 1 ? '' : 's'}? This will remove them from your dashboard and delete their images from storage if possible.`
                  : `Are you sure you want to delete "${confirmDelete.name}"? This will remove the design from your dashboard and delete its image from storage if possible.`}
              </p>
              <div className="pp-modal-actions">
                <button type="button" className="secondary-button" onClick={() => setConfirmDelete(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="pp-btn-delete"
                  onClick={async () => {
                    const target = confirmDelete;
                    setIsDeleting(true);
                    try {
                      if (target.type === 'many') {
                        await deleteSelected();
                      } else {
                        startDeleteProgress(1);
                        const result = await deleteDesign(target.id);
                        finishDeleteProgress(1, result?.deletedIds?.length || 0, result?.failedIds?.length || 0);
                      }
                    } finally {
                      setIsDeleting(false);
                    }
                  }}
                >
                  {confirmDelete.type === 'many' ? 'Delete Designs' : 'Delete Design'}
                </button>
              </div>
            </div>
          )}
        </div>,
        document.body
      )}
    </section>
  );
}
