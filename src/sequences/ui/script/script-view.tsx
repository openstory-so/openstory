import { openAssistant } from '@/assistant/ui/assistant-store';
import { elementKindFromFilename } from '@/cast/element-kind';
import { ThinkingBar } from '@/ui/ai/thinking-bar';
import { useAuthGate } from '@/platform/ui/auth/auth-gate-provider';
import { InButtonCost } from '@/billing/ui/action-cost';
import {
  FREE_SCRIPT_MAX_CHARS,
  FREE_SEQUENCE_LIMIT,
  freeSketchRefusal,
} from '@/billing/free-sketch';
import { useVoiceDesignAvailable } from '@/cast/ui/use-voice-design-available';
import {
  useViaAvailability,
  viaAvailabilityQueryOptions,
} from '@/models/ui/use-via-availability';
import { DRAFT_FINAL_RESOLUTION } from '@/motion/draft-mode';
import { PremiumCard } from '@/ui/cards/premium-card';
import {
  ElementSelector,
  type ElementSelectorHandle,
} from '@/cast/ui/element/element-selector';
import { GenerateSequenceIcon } from '@/ui/icons/generate-sequence-icon';
import { LocationSuggestionSelector } from '@/cast/ui/location-library/location-suggestion-selector';
import {
  buildMentionItems,
  libraryCharacterIdOf,
  libraryLocationIdOf,
  libraryLocationMentionItems,
  libraryMentionItems,
  type MentionItem,
} from '@/shots/ui/prompt-mention/mention-items';
import {
  useAttachLibraryCharacter,
  useLibraryCharacters,
} from '@/cast/ui/use-organization-characters';
import { GenerationStopAlert } from '@/sequences/ui/generation/generation-stop-alert';
import { GenerationSettings } from '@/ui/settings/generation-settings';
import { StyleCategorySelect } from '@/look/ui/style-category-select';
import { StyleSelector } from '@/look/ui/style-selector';
import { CastSelector } from '@/cast/ui/cast-selector';
import { renderingOfStyle } from '@/cast/rendering';
import { parseStyleConfig } from '@/look/style-config';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/shadcn/alert-dialog';
import { Button, buttonVariants } from '@/ui/shadcn/button';
import { CardContent, CardFooter, CardHeader } from '@/ui/shadcn/card';
import { Kbd, KbdGroup } from '@/ui/shadcn/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/shadcn/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/ui/shadcn/sheet';
import { useIsMobile } from '@/ui/use-mobile';
import { ToggleGroup, ToggleGroupItem } from '@/ui/shadcn/toggle-group';
import { enhanceScriptStreamFn } from '@/models/ai.fn';
import { useAutoScroll } from '@/ui/use-auto-scroll';
import { BILLING_BALANCE_KEY } from '@/billing/ui/use-billing-balance';
import { BILLING_TRANSACTIONS_KEY } from '@/billing/ui/use-billing-balance-realtime';
import { useBillingGate } from '@/billing/ui/use-billing-gate';
import {
  NEW_SEQUENCE_VIDEO_MODEL,
  useGenerationSettings,
} from '@/sequences/ui/use-generation-settings';
import {
  allowsUnfundedGeneration,
  DEFAULT_GENERATION_STOP_AT,
  flagsFromStopAt,
  includesStage,
  runScopeLabel,
  type GenerationStage,
} from '@/sequences/pipeline';
import { useComposedScript } from '@/shots/ui/use-scenes';
import { useSequenceCharacters } from '@/cast/ui/use-sequence-characters';
import {
  useSequenceElements,
  type DraftElementUpload,
} from '@/cast/ui/use-sequence-elements';
import {
  useAttachLocation,
  useSequenceLocations,
} from '@/cast/ui/use-sequence-locations';
import { useOrganizationLocationList } from '@/cast/ui/use-organization-locations';
import { TARGET_DURATION_PRESETS } from '@/sequences/ui/target-duration-chip';
import {
  useRecommendedStyles,
  useStyle,
  useStyles,
} from '@/look/ui/use-styles';
import { AUTO_STYLE_ID } from '@/look/auto-style';
import { errorMessage } from '@/platform/errors';
import { toast } from 'sonner';
import {
  assessDurationFit,
  briefRequestsUnrenderableText,
  formatClipGrid,
  TITLE_CARD_NOTE,
} from '@/models/enhance-duration';
import { toEnhanceInputs } from '@/models/enhance-inputs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBlankSequenceFn } from '@/sequences/sequences.fn';
import { useNavigate } from '@tanstack/react-router';
import {
  parkCreatingSequence,
  peekCreatingSequence,
} from '@/sequences/ui/creating-sequence';
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_MUSIC_MODEL,
  DEFAULT_VIDEO_MODEL,
  IMAGE_TO_VIDEO_MODELS,
  isOfferedVideoModel,
  safeAudioModel,
  safeImageToVideoModel,
  safeTextToImageModel,
  supportsDraftMode,
  videoModelDisplayName,
  type AudioModel,
  type ImageToVideoModel,
  type TextToImageModel,
} from '@/models/models';
import {
  applyGenerationMode,
  TURBO_DEFAULT_VIDEO,
  type GenerationMode,
} from '@/models/generation-mode';
import {
  DEFAULT_ANALYSIS_MODEL,
  isValidAnalysisModelId,
  type AnalysisModelId,
} from '@/models/models.config';
import { SCRIPT_SHORT_THRESHOLD } from '@/models/should-enhance';
import { useDraftGenerationEstimate } from '@/sequences/ui/use-draft-generation-estimate';
import { clampResolution } from '@/models/resolutions';
import type { Resolution } from '@/models/resolutions';
import { availableResolutions } from '@/models/ui/resolution-support';
import type { AspectRatio } from '@/models/aspect-ratios';
import {
  markPendingIntent,
  takePendingIntent,
} from '@/sequences/ui/generation/pending-generate';

import { replaceTokenInText } from '@/cast/cascade-rename';
import {
  shouldRestoreComposerDraft,
  clearSequenceDraft,
  EMPTY_SEQUENCE_DRAFT,
  readSequenceDraft,
  writeSequenceDraft,
  type PersistableSequenceDraft,
  type SequenceDraft,
} from './sequence-draft';
import {
  pickShuffleStyle,
  sampleScriptForStyle,
} from '@/look/ui/composer-sample';
import {
  ALL_COMPOSER_STYLE_CATEGORIES,
  DEFAULT_COMPOSER_STYLE_CATEGORY,
  styleAfterComposerCategoryChange,
  styleCategoryGroupKey,
} from '@/look/ui/composer-style-row';
import { cn } from '@/ui/utils';
import {
  dataTransferHasImages,
  extractImagesFromSnapshot,
  snapshotDataTransfer,
  toastDragImportCorsError,
} from '@/ui/drag-images';
import type { Sequence } from '@/platform/server/db/schema';
import { usePostHog } from '@posthog/react';
import {
  ImagePlus,
  Library,
  Loader2,
  Shuffle,
  Sparkles,
  Square,
  Undo2,
  Wand2,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from 'react';
import { VoiceInputButton } from '@/ui/voice/voice-input-button';
import { useEditorDictation } from '@/ui/use-dictation';
import { ScriptEditor } from './script-editor';
import { AssistantContextItem } from '@/assistant/ui/assistant-context-item';
function useSequenceDraft() {
  const [draft, setDraft] = useState<SequenceDraft>(EMPTY_SEQUENCE_DRAFT);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const loaded = readSequenceDraft();
    if (loaded) {
      setDraft(loaded);
    }
    setIsLoaded(true);
  }, []);

  const saveDraft = useCallback((data: PersistableSequenceDraft) => {
    setDraft({ ...data, savedAt: Date.now() });
    writeSequenceDraft(data);
  }, []);

  const clearDraft = useCallback(() => {
    setDraft(EMPTY_SEQUENCE_DRAFT);
    clearSequenceDraft();
  }, []);

  return { draft, isLoaded, saveDraft, clearDraft };
}

/** Empty-composer copy (#1255): visible until the user types or shuffles.
 *  Keep this to ~1–2 lines so it fits the phone editor floor. */
const COMPOSER_SCRIPT_PLACEHOLDER =
  'Paste a screenplay, or a one-liner we can expand - not a prompt.';

function DurationFitHint({
  videoModel,
  script,
}: {
  videoModel: ImageToVideoModel;
  script: string;
}) {
  const fit = assessDurationFit(script, videoModel);
  const grid = formatClipGrid(fit.clipGrid);
  const modelName = videoModelDisplayName(videoModel);
  const snapped =
    fit.snappedSeconds != null
      ? ` This script renders at ${fit.snappedSeconds}s.`
      : '';
  return (
    <p className="max-w-xs text-xs text-muted-foreground">
      {`${modelName} clips: ${grid}.${snapped}`}
    </p>
  );
}

export const ScriptView: FC<{
  organizationId?: string;
  sequence?: Sequence;
  flat?: boolean;
  /** Extra classes merged onto the outer card — e.g. a height bound on the
   *  logged-out new-sequence page so a large paste scrolls instead of growing
   *  the page (#1000). */
  className?: string;
  loading?: boolean;
  onSuccess?: (sequenceIds: string[]) => void;
  onCancel?: () => void;
  /** Seed the composer's initial script/style — used by the new-sequence page
   *  to prefill from a sample style (`?style=<id>`). Takes precedence over the
   *  saved draft for the initial value; remount (via `key`) to re-seed. */
  initialScript?: string;
  initialStyleId?: string;
  /** Marks `initialScript` as a style sample (#1187): the composer treats it
   *  as an untouched sample — the script follows style picks, Shuffle shows,
   *  and Generate skips the enhance nudge — until the user edits it. */
  initialScriptIsSample?: boolean;
  /** Notified when the user picks a style, so the new-sequence page can mirror
   *  it into `?style=`. Not called for the auto-selected default. */
  onStyleChange?: (styleId: string) => void;
  /**
   * Allow editing an analysed sequence's derived script (#1037).
   *
   * Normally that text is read-only here: it's the composed scene-script
   * document, whose canonical home is `scene_script_versions` and whose editor
   * is the Scenes script view — typing into it would edit nothing. On the
   * copy-a-sequence path (`/sequences/new?from=`, logged-in) it's just the seed for a new
   * analysis, so it must be editable.
   */
  allowScriptEdit?: boolean;
}> = ({
  organizationId,
  sequence,
  loading = false,
  flat,
  className,
  onCancel,
  initialScript,
  initialStyleId,
  initialScriptIsSample = false,
  onStyleChange,
  allowScriptEdit = false,
}) => {
  const queryClient = useQueryClient();
  const isEditing = !!sequence?.id;
  const voiceDesignAvailable = useVoiceDesignAvailable();
  const viaAvailability = useViaAvailability();
  // Observes the cache only: unanswered for a visitor and while it loads.
  const viasKnown =
    useQuery({ ...viaAvailabilityQueryOptions, enabled: false }).data != null;
  const { data: composedScriptData } = useComposedScript(sequence?.id);
  const composedScript = composedScriptData?.script;
  // Analyzed sequences derive the document from scene versions (#1030), so the
  // text is read-only — unless we're seeding a copy, where it feeds a fresh
  // analysis rather than standing in for the canonical version.
  const isDerivedScript = isEditing && !!composedScript && !allowScriptEdit;
  const baseScript = composedScript ?? sequence?.script;

  // `isPending` (not `isLoading`) so the skeleton state is shown whenever
  // there is no styles data yet. `/` prefetches the public catalogue in
  // beforeLoad (#1182), so anonymous SSR renders tiles instead of skeletons.
  const { data: styles = [], isPending: isLoadingStyles } = useStyles();

  // Local script override — undefined means "show the canonical baseScript".
  // For existing sequences that is the composed scene-script document once the
  // query resolves (#1030); until then baseScript falls back to sequence.script.
  // New-sequence creation leaves this undefined and the draft-sync effect fills
  // it from localStorage. initialScript (sample-style prefill) wins outright.
  // Bare create starts empty (#1255) so the placeholder is visible; Automatic
  // is the default style so Generate has a pick without pre-selecting Action.
  const [contentState, setContentState] = useState<{
    script: string | null | undefined;
    styleId: string | null;
  }>({
    script: initialScript ?? (isEditing ? undefined : sequence?.script),
    styleId:
      initialStyleId ?? sequence?.styleId ?? (isEditing ? null : AUTO_STYLE_ID),
  });
  const { script, styleId } = contentState;

  // Sample state (#1187): non-null while the editor shows an untouched sample
  // script for that style. While set, the script follows style picks (swapping
  // to the new style's sample), Generate skips the enhance nudge, and the
  // draft stores the sample so login/reload restore it (#1384). Any user edit
  // or enhance clears it. Only an explicit seed (`?style=` Try, Shuffle,
  // style-detail Try) enters this state now — the bare composer does not
  // auto-seed (#1255).
  const [sampleStyleId, setSampleStyleId] = useState<string | null>(
    initialScriptIsSample && initialScript && initialStyleId
      ? initialStyleId
      : null
  );

  const setScript = (v: string | null | undefined) =>
    setContentState((s) => ({ ...s, script: v }));
  const setStyleId = (v: string | null) =>
    setContentState((s) => ({ ...s, styleId: v }));
  // A user-initiated style pick: update local state and mirror it to the URL.
  // The auto-selected default calls `setStyleId` directly, so a
  // bare composer URL stays bare until the user actually chooses.
  const selectStyle = (nextStyleId: string) => {
    setStyleId(nextStyleId);
    onStyleChange?.(nextStyleId);
  };

  // Load saved settings from localStorage
  const {
    settings: savedSettings,
    isLoaded: settingsLoaded,
    save: saveSettings,
  } = useGenerationSettings();

  // Load draft from localStorage (script, style, location)
  const { draft, isLoaded: draftLoaded, saveDraft } = useSequenceDraft();

  // Which video models can render reference-only for this organization — resolved
  // server-side and seeded by the `_app` route loader.
  const { referenceOnlyModels } = viaAvailability;

  // Initialize with sequence values (if editing) or localStorage defaults (if creating)
  const sequenceAnalysisModels: AnalysisModelId[] = useMemo(() => {
    if (isEditing && sequence.analysisModel) {
      return isValidAnalysisModelId(sequence.analysisModel)
        ? [sequence.analysisModel]
        : [DEFAULT_ANALYSIS_MODEL];
    }
    return savedSettings.analysisModels;
  }, [isEditing, sequence?.analysisModel, savedSettings.analysisModels]);

  const [genSettings, setGenSettings] = useState<{
    generationMode: GenerationMode;
    analysisModels: AnalysisModelId[];
    aspectRatio: AspectRatio;
    resolution: Resolution;
    imageModels: TextToImageModel[];
    videoModels: ImageToVideoModel[];
    stopAt: GenerationStage;
    generateStartFrames: boolean;
    draftMotion: boolean;
    audioModels: AudioModel[];
  }>(() => ({
    generationMode: savedSettings.generationMode,
    analysisModels: sequenceAnalysisModels,
    aspectRatio: isEditing ? sequence.aspectRatio : savedSettings.aspectRatio,
    resolution: isEditing ? sequence.resolution : savedSettings.resolution,
    imageModels:
      isEditing && sequence.imageModel
        ? [safeTextToImageModel(sequence.imageModel, DEFAULT_IMAGE_MODEL)]
        : savedSettings.imageModels,
    videoModels:
      isEditing && sequence.videoModel
        ? [safeImageToVideoModel(sequence.videoModel, DEFAULT_VIDEO_MODEL)]
        : savedSettings.videoModels,
    stopAt: isEditing
      ? (sequence.generationStopAt ?? DEFAULT_GENERATION_STOP_AT)
      : savedSettings.stopAt,
    // Editing an existing sequence inherits its mode; a new one starts from
    // the remembered setting.
    generateStartFrames: isEditing
      ? sequence.generateStartFrames
      : savedSettings.generateStartFrames,
    draftMotion: isEditing ? sequence.draftMotion : savedSettings.draftMotion,
    audioModels:
      isEditing && sequence.musicModel
        ? [safeAudioModel(sequence.musicModel, DEFAULT_MUSIC_MODEL)]
        : savedSettings.audioModels,
  }));
  const {
    analysisModels,
    aspectRatio,
    imageModels,
    videoModels,
    stopAt,
    generateStartFrames,
    draftMotion,
    audioModels,
  } = genSettings;
  // Not a choice (#2004): every new sequence records dialogue wherever this
  // deployment can design a voice. A character is turned off on the character.
  const generateVoices =
    voiceDesignAvailable !== false && savedSettings.generateVoices;
  // Draft first (#1756) is offered while a chosen model has a draft mode and
  // this organization reaches Ark (an organization on its own fal key does not, and a draft
  // submit there refuses). The remembered setting is kept either way; only
  // what is sent is gated.
  const offerDraftMotion =
    videoModels.some(supportsDraftMode) && viaAvailability.byteplus;
  const draftFirst = draftMotion && offerDraftMotion;
  // Derived, not stored: the picker only offers tiers the chosen models serve,
  // so a 4K pick made under one model reads as the nearest tier under a model
  // that can't reach it — and comes back if they switch back. Draft first
  // pins it: Ark renders a draft's final at 1080p and nothing else.
  const resolution = draftFirst
    ? DRAFT_FINAL_RESOLUTION
    : clampResolution(
        genSettings.resolution,
        availableResolutions({
          imageModels,
          videoModels: includesStage(stopAt, 'motion') ? videoModels : [],
          aspectRatio,
        })
      );
  const updateGen = <K extends keyof typeof genSettings>(
    key: K,
    value: (typeof genSettings)[K]
  ) =>
    setGenSettings((s) =>
      applyGenerationMode({ ...s, [key]: value }, s.generationMode)
    );
  /**
   * Turning start frames OFF narrows the motion list, which can strand a
   * selection the server would then reject at submit. Drop the models that
   * cannot render without a start frame, falling back to the first capable one
   * so the selection is never empty.
   */
  const withStartFrames = (s: typeof genSettings, next: boolean) => {
    const capable = next
      ? s.videoModels
      : s.videoModels.filter((m) => referenceOnlyModels.includes(m));
    const fallback = referenceOnlyModels[0];
    const videoModels =
      capable.length > 0 ? capable : fallback ? [fallback] : s.videoModels;
    return applyGenerationMode(
      { ...s, generateStartFrames: next, videoModels },
      s.generationMode
    );
  };
  const [selections, setSelections] = useState({
    locationIds: sequence?.suggestedLocationIds ?? [],
    // Organization characters picked for a sequence that does not exist yet, in the
    // cast picker or with `@` (#2050): create casts every one.
    castCharacterIds: [] as string[],
  });
  const { locationIds: selectedLocationIds, castCharacterIds } = selections;
  const [draftElements, setDraftElements] = useState<DraftElementUpload[]>([]);
  const [isElementBusy, setIsElementBusy] = useState(false);
  // A new character's photo or sheet still finishing (#2254).
  const [isCastBusy, setIsCastBusy] = useState(false);
  const elementSelectorRef = useRef<ElementSelectorHandle>(null);
  const dragCounterRef = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const allowElementDrop = !loading && (!isEditing || !!sequence);

  const hasDraggedImages = (e: React.DragEvent<HTMLElement>) =>
    dataTransferHasImages(e.dataTransfer);

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!allowElementDrop || !hasDraggedImages(e)) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    if (dragCounterRef.current === 1) setIsDraggingFiles(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!allowElementDrop || !hasDraggedImages(e)) return;
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDraggingFiles(false);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!allowElementDrop || !hasDraggedImages(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!allowElementDrop || !hasDraggedImages(e)) return;
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    // A nested dropzone (location dialog, element popover) already took
    // this drop — portals still bubble React events here, so don't add it as
    // an element too (#1269).
    if (e.defaultPrevented) return;
    e.preventDefault();
    const snapshot = snapshotDataTransfer(e.dataTransfer);
    void extractImagesFromSnapshot(snapshot).then(({ files, failedUrls }) => {
      if (files.length > 0) {
        elementSelectorRef.current?.addFiles(files);
        elementSelectorRef.current?.open();
        return;
      }
      if (failedUrls.length > 0) {
        toastDragImportCorsError();
      }
    });
  };

  const posthog = usePostHog();

  // Derive style metadata for motion model filtering
  const selectedStyle = useMemo(
    () => styles.find((s) => s.id === (styleId || sequence?.styleId)),
    [styles, styleId, sequence?.styleId]
  );
  const styleCategory = selectedStyle?.category ?? undefined;

  // Automatic style (#1213): a fresh `auto` pick, or — when editing — the
  // sequence's own script-derived style (not in the library list, so it is
  // resolved by id). Regenerating from it sends the bound style id, which
  // `createSequences` clones for the new sequence.
  const effectiveStyleId = styleId || sequence?.styleId || null;
  const needsBoundStyleLookup =
    !isLoadingStyles &&
    effectiveStyleId != null &&
    effectiveStyleId !== AUTO_STYLE_ID &&
    !styles.some((s) => s.id === effectiveStyleId);
  const { data: boundStyle } = useStyle(
    needsBoundStyleLookup ? effectiveStyleId : ''
  );
  const autoStyleSelected =
    effectiveStyleId === AUTO_STYLE_ID ||
    (boundStyle?.sequenceId != null && boundStyle.id === effectiveStyleId);

  // The row follows the selected style, except while the user parks on All
  // styles (`categoryOverride`). Draft / `?style=` / tile picks then show
  // that family's strip without a snap effect.
  const [categoryOverride, setCategoryOverride] = useState<string | null>(null);
  const styleCategoryFilter =
    categoryOverride ??
    (selectedStyle
      ? styleCategoryGroupKey(selectedStyle, styles)
      : DEFAULT_COMPOSER_STYLE_CATEGORY);

  const handleStyleSelect = (nextStyleId: string) => {
    selectStyle(nextStyleId);
    // Follow the pick's family unless the user is browsing All styles.
    if (categoryOverride !== ALL_COMPOSER_STYLE_CATEGORIES) {
      setCategoryOverride(null);
    }
  };

  const handleStyleCategoryChange = (next: string) => {
    setCategoryOverride(next);
    // Named families replace the pick; All only changes the strip.
    const first = styleAfterComposerCategoryChange(styles, next);
    if (first) selectStyle(first.id);
  };

  // Sample swaps (#1187): Shuffle picks a random other style's sample; the
  // style detail dialog's "Try" swaps in that specific style's sample. Both
  // guard the user's own text — replacing it goes through a confirm dialog,
  // and the pending action is remembered here until confirmed.
  const [sampleReplaceConfirm, setSampleReplaceConfirm] = useState<
    { kind: 'shuffle' } | { kind: 'try'; styleId: string } | null
  >(null);
  const applySampleForStyle = (
    style: (typeof styles)[number],
    event: 'sample_script_shuffled' | 'sample_script_tried'
  ) => {
    const sample = sampleScriptForStyle(style);
    if (!sample) return;
    posthog.capture(event, { style_id: style.id });
    setContentState((s) => ({ ...s, script: sample }));
    setSampleStyleId(style.id);
    // A stale Undo (from a pre-swap enhance) would restore text the sample
    // state no longer describes.
    setEnhance('canUndoEnhance', false);
    handleStyleSelect(style.id);
  };
  // The mic sits in the toolbar next to Shuffle; dictation streams into the
  // editor through this handle.
  const { ref: scriptEditorRef, voice: scriptVoice } = useEditorDictation();

  const handleShuffleSample = () => {
    const next = pickShuffleStyle(styles, styleId, Math.random);
    if (next) applySampleForStyle(next, 'sample_script_shuffled');
  };
  // Signed-in `/` prefetches the *public* catalogue; useStyles then fetches
  // the organization list (a different query key). Until that lands, `styles` is []
  // and Shuffle would no-op (#1384).
  const canShuffle = pickShuffleStyle(styles, styleId, () => 0) != null;
  const handleTrySample = (tryStyleId: string) => {
    const style = styles.find((s) => s.id === tryStyleId);
    if (style) applySampleForStyle(style, 'sample_script_tried');
  };
  const hasOwnText = () => !sampleStyleId && (script ?? '').trim().length > 0;
  const requestShuffle = () => {
    if (hasOwnText()) {
      setSampleReplaceConfirm({ kind: 'shuffle' });
      return;
    }
    handleShuffleSample();
  };
  const requestTryStyle = (tryStyleId: string) => {
    if (hasOwnText()) {
      setSampleReplaceConfirm({ kind: 'try', styleId: tryStyleId });
      return;
    }
    handleTrySample(tryStyleId);
  };

  // Backstop: if create mode ever has no pick, land on Automatic rather than
  // the first catalogue tile (Action). Initial state already sets this.
  useEffect(() => {
    if (isEditing || styleId || sequence?.styleId) return;
    setStyleId(AUTO_STYLE_ID);
  }, [isEditing, styleId, sequence?.styleId]);

  // Sequence cast/elements/locations drive @-mention pills in the script
  // editor — same canonical tags the scene prompt editors use. An existing
  // (analysed) sequence has all three; on the create screen only the uploaded
  // draft elements exist, so their tokens pill (and `@`-complete) from local
  // state instead (#1079). Always defined — the editor's mention extension is
  // registered at init and can't be enabled later.
  const mentionSequenceId = sequence?.id;
  const { requireAuth, isAuthenticated } = useAuthGate();
  // Organization characters not cast here are offered too, and attach on pick
  // (#2050): straight onto the sequence when there is one, else onto the
  // draft, which create casts before analysis.
  const { data: libraryCharacters, isError: libraryCharactersFailed } =
    useLibraryCharacters(isAuthenticated);
  const attachLibraryCharacter = useAttachLibraryCharacter();
  // The organization's locations, the same way (#1695): a pick links the sequence
  // to one, or goes onto the draft's suggested locations.
  const { data: organizationLocations, isError: organizationLocationsFailed } =
    useOrganizationLocationList(isAuthenticated);
  const attachLocation = useAttachLocation();
  const { data: mentionElements } = useSequenceElements(mentionSequenceId);
  const { data: mentionCharacters } = useSequenceCharacters(
    mentionSequenceId ?? ''
  );
  const { data: mentionLocations } = useSequenceLocations(
    mentionSequenceId ?? ''
  );
  const mentionItems = useMemo(() => {
    const library = libraryCharacters ?? [];
    const libraryRows = library.map((c) => ({
      id: c.id,
      name: c.name,
      sheetImageUrl: c.sheetImageUrl,
    }));
    // On the create screen a picked organization character is the cast, whether or
    // not the script names her yet.
    const draftCast = libraryRows
      .filter((c) => castCharacterIds.includes(c.id))
      .map((c) => ({ ...c, characterId: c.id, consistencyTag: null }));
    const cast = mentionSequenceId ? (mentionCharacters ?? []) : draftCast;
    const items = mentionSequenceId
      ? buildMentionItems({
          characters: cast,
          elements: mentionElements ?? [],
          locations: mentionLocations ?? [],
        })
      : buildMentionItems({
          characters: cast,
          elements: draftElements.map((el) => ({
            id: el.tempPath,
            token: el.token,
            description: el.description,
            imageUrl: el.tempPublicUrl,
            consistencyTag: el.consistencyTag,
            kind: elementKindFromFilename(el.filename) ?? 'image',
          })),
          locations: [],
        });
    return [
      ...items,
      ...libraryMentionItems(libraryRows, new Set(cast.map((c) => c.id))),
      // A draft has no locations of its own yet, so every organization location is
      // offered; picking one twice is the same pick.
      ...libraryLocationMentionItems(
        organizationLocations ?? [],
        new Set((mentionLocations ?? []).map((l) => l.id))
      ),
    ];
  }, [
    mentionSequenceId,
    mentionCharacters,
    mentionElements,
    mentionLocations,
    draftElements,
    libraryCharacters,
    castCharacterIds,
    organizationLocations,
  ]);

  // A picked library row inserts her name as a cast row would; the attach
  // runs beside it. A refused attach (a live cast member already has the
  // name) leaves the name as prose and says why.
  const onMentionSelect = (item: MentionItem): MentionItem => {
    const locationId = libraryLocationIdOf(item);
    if (locationId) {
      if (mentionSequenceId) {
        attachLocation.mutate(
          { sequenceId: mentionSequenceId, locationId },
          {
            onError: (error) =>
              toast.error(`Could not add ${item.label}`, {
                description: errorMessage(error),
              }),
          }
        );
      } else {
        setSelections((s) =>
          s.locationIds.includes(locationId)
            ? s
            : { ...s, locationIds: [...s.locationIds, locationId] }
        );
      }
      // Its name in capitals, as a scene heading reads.
      const { pickOnly: _pickOnly, ...picked } = item;
      return picked;
    }
    const characterId = libraryCharacterIdOf(item);
    if (!characterId) return item;
    if (mentionSequenceId) {
      attachLibraryCharacter.mutate(
        { sequenceId: mentionSequenceId, characterId },
        {
          onError: (error) =>
            toast.error(`Could not add ${item.label}`, {
              description: errorMessage(error),
            }),
        }
      );
    } else {
      setSelections((s) =>
        s.castCharacterIds.includes(characterId)
          ? s
          : { ...s, castCharacterIds: [...s.castCharacterIds, characterId] }
      );
    }
    const { pickOnly: _pickOnly, ...picked } = item;
    return { ...picked, section: 'cast' };
  };

  // Renaming a draft element rewrites its token references in the script so
  // the tile name and what the analyser will see stay in sync (the persisted
  // path does the same server-side via cascadeRename).
  const handleDraftTokenRename = useCallback(
    (oldToken: string, newToken: string) => {
      setContentState((s) => {
        if (!s.script) return s;
        const rewritten = replaceTokenInText(s.script, oldToken, newToken);
        return rewritten === s.script ? s : { ...s, script: rewritten };
      });
    },
    []
  );
  // Sync draft state when creating new sequences (not editing). A Try /
  // Use-this-style seed for a *different* style is just-now intent and wins;
  // the same-style leftover `?style=` after login/reload restores the draft
  // (typed text or Shuffle/Try sample) (#1384).
  const hasSyncedDraftRef = React.useRef(false);
  const skipPersistAfterRestoreRef = React.useRef(false);
  useEffect(() => {
    if (isEditing || loading) {
      hasSyncedDraftRef.current = false;
      return;
    }
    if (!draftLoaded) return;
    if (hasSyncedDraftRef.current) return;
    hasSyncedDraftRef.current = true;
    if (!shouldRestoreComposerDraft(draft, initialStyleId)) {
      return;
    }
    skipPersistAfterRestoreRef.current = true;
    setContentState((s) => ({
      script: draft.script,
      styleId: draft.styleId || s.styleId,
    }));
    setSampleStyleId(draft.sampleStyleId);
    setSelections((s) => ({
      locationIds:
        draft.selectedLocationIds.length > 0
          ? draft.selectedLocationIds
          : s.locationIds,
      castCharacterIds:
        draft.castCharacterIds.length > 0
          ? draft.castCharacterIds
          : s.castCharacterIds,
    }));
    if (draft.elementUploads.length > 0) {
      setDraftElements(draft.elementUploads);
    }
  }, [isEditing, loading, draftLoaded, draft, initialStyleId]);

  // While the sample is untouched, the script follows the style: picking a
  // different style (tile, category row, or Shuffle) swaps in that style's
  // sample instead of stranding the old style's text under the new look.
  useEffect(() => {
    if (!sampleStyleId || !styleId || styleId === sampleStyleId) return;
    const style = styles.find((s) => s.id === styleId);
    if (!style) return;
    const sample = sampleScriptForStyle(style);
    setContentState((s) => ({ ...s, script: sample ?? '' }));
    setSampleStyleId(sample ? style.id : null);
  }, [sampleStyleId, styleId, styles]);

  // Sync state with savedSettings when creating new sequences (not when editing)
  // Use a ref to track if we've already synced to avoid loops
  const hasSyncedRef = React.useRef(false);
  useEffect(() => {
    // Reset sync flag when switching modes
    if (isEditing) {
      hasSyncedRef.current = false;
      return;
    }
    // Wait for localStorage to load before syncing
    if (!settingsLoaded) {
      return;
    }
    // Sync once when creating new sequence
    if (!hasSyncedRef.current) {
      setGenSettings({
        generationMode: savedSettings.generationMode,
        aspectRatio: savedSettings.aspectRatio,
        resolution: savedSettings.resolution,
        analysisModels: savedSettings.analysisModels,
        imageModels: savedSettings.imageModels,
        videoModels: savedSettings.videoModels,
        stopAt: savedSettings.stopAt,
        generateStartFrames: savedSettings.generateStartFrames,
        draftMotion: savedSettings.draftMotion,
        audioModels: savedSettings.audioModels,
      });
      hasSyncedRef.current = true;
    }
  }, [isEditing, settingsLoaded, savedSettings]);

  // Persist settings to localStorage when creating new sequences (not when editing)
  // Only save after initial load to prevent overwriting with defaults
  useEffect(() => {
    if (!isEditing && settingsLoaded) {
      saveSettings(genSettings);
    }
  }, [isEditing, settingsLoaded, genSettings, saveSettings]);

  // Persist draft to localStorage when creating new sequences. Shuffle/Try
  // samples are user intent — store the text and sampleStyleId so login and
  // reload restore the same composer (#1384).
  useEffect(() => {
    if (isEditing || !draftLoaded || !hasSyncedDraftRef.current) return;
    if (skipPersistAfterRestoreRef.current) {
      skipPersistAfterRestoreRef.current = false;
      return;
    }
    saveDraft({
      script: script ?? '',
      styleId,
      sampleStyleId,
      selectedLocationIds,
      castCharacterIds,
      elementUploads: draftElements,
    });
  }, [
    isEditing,
    draftLoaded,
    script,
    sampleStyleId,
    styleId,
    selectedLocationIds,
    castCharacterIds,
    draftElements,
    saveDraft,
  ]);

  // Auto-fallback motion models when style changes away from a required
  // category — any selected model whose requiredStyleCategory no longer matches
  // is swapped for the default; the result is deduped. A new sequence also
  // swaps the Seedance 2.5 default for the Turbo one where this organization cannot
  // reach BytePlus (#2004) — only once the server has answered, so the
  // conservative stand-in is never remembered as their pick.
  useEffect(() => {
    const coerced = videoModels.map((m) => {
      if (
        !isEditing &&
        viasKnown &&
        m === NEW_SEQUENCE_VIDEO_MODEL &&
        !isOfferedVideoModel(m, viaAvailability)
      ) {
        return TURBO_DEFAULT_VIDEO;
      }
      const model = IMAGE_TO_VIDEO_MODELS[m];
      return 'requiredStyleCategory' in model &&
        model.requiredStyleCategory !== styleCategory
        ? DEFAULT_VIDEO_MODEL
        : m;
    });
    const deduped = [...new Set(coerced)];
    if (
      deduped.length !== videoModels.length ||
      deduped.some((m, i) => m !== videoModels[i])
    ) {
      updateGen('videoModels', deduped);
    }
  }, [styleCategory, videoModels, isEditing, viasKnown, viaAvailability]);

  const [targetDuration, setTargetDuration] = useState(30);
  // Only Enhance sets the sequence's target (#1593): a pasted script's length
  // is its own. Set when an enhance stream finishes, cleared by Undo.
  const [enhancedTarget, setEnhancedTarget] = useState<number | null>(null);
  const [enhancePopoverOpen, setEnhancePopoverOpen] = useState(false);
  // Thinking is streamed on its own channel and kept out of `enhanceUI` — it
  // updates per token, and re-rendering the whole enhance state object on every
  // reasoning delta would churn the editor with it.
  const [thinkingText, setThinkingText] = useState('');
  const [thinkingActive, setThinkingActive] = useState(false);

  const [enhanceUI, setEnhanceUI] = useState({
    isEnhancing: false,
    error: null as string | null,
    showRegenerateConfirm: false,
    showEnhanceNudge: false,
    canUndoEnhance: false,
  });
  const {
    isEnhancing,
    error: enhanceError,
    showRegenerateConfirm,
    showEnhanceNudge,
    canUndoEnhance,
  } = enhanceUI;
  const setEnhance = <K extends keyof typeof enhanceUI>(
    key: K,
    value: (typeof enhanceUI)[K]
  ) => setEnhanceUI((s) => ({ ...s, [key]: value }));

  const navigate = useNavigate();
  const blankSequence = useMutation({
    mutationFn: () => {
      const style = styleId || sequence?.styleId;
      const analysisModel = analysisModels[0];
      if (!style || !analysisModel) throw new Error('Choose a style');
      return createBlankSequenceFn({
        data: {
          styleId: style,
          aspectRatio,
          resolution: genSettings.resolution,
          analysisModel,
          imageModel: imageModels[0] ?? DEFAULT_IMAGE_MODEL,
          videoModel: videoModels[0] ?? DEFAULT_VIDEO_MODEL,
        },
      });
    },
    onSuccess: (created) => {
      void navigate({
        to: '/sequences/$id/scenes',
        params: { id: created.id },
      });
    },
    onError: (error) => {
      toast.error('Could not start a blank sequence', {
        description: errorMessage(error),
      });
    },
  });
  const { needsBillingSetup, showGate, freeSequencesLeft } = useBillingGate();
  // Same terms the server checks in createSequences (#2390).
  const isFreeRun = (run: {
    stopAt: GenerationStage;
    generateStartFrames: boolean;
  }) =>
    freeSequencesLeft > 0 &&
    freeSketchRefusal({ ...run, script: script ?? baseScript ?? '' }) === null;
  const freeSketch = isFreeRun({ stopAt, generateStartFrames });
  const runNeedsFunds = (run: {
    stopAt: GenerationStage;
    generateStartFrames: boolean;
  }) =>
    needsBillingSetup &&
    !isFreeRun(run) &&
    !allowsUnfundedGeneration(run.stopAt);

  // Style recommendations. We rank a *snapshot* of the script (not the live
  // value) so the LLM call only fires on an explicit trigger — Recommend in
  // the style-category menu (never automatically, #1279) — and editing the
  // script afterwards doesn't re-spend a call on every keystroke. Repeats
  // are free (cached by script hash in useRecommendedStyles).
  const [recommendScript, setRecommendScript] = useState<string | null>(null);
  const {
    data: recommendData,
    isFetching: isRecommending,
    isError: recommendFailed,
    refetch: refetchRecommendations,
  } = useRecommendedStyles(recommendScript, {
    enabled: recommendScript !== null,
  });
  const recommendations = recommendData?.recommendations;
  const currentScriptText = (script ?? sequence?.script ?? '').trim();
  const recommendationsStale =
    recommendScript !== null && currentScriptText !== recommendScript;
  const activeRecommendations =
    !recommendationsStale && recommendations?.length
      ? recommendations
      : undefined;
  const isRecommended = !!activeRecommendations && !isRecommending;
  const recommendButtonLabel = isRecommended ? 'Recommended' : 'Recommend';
  // The shortlist ran but turned up nothing usable (or errored). Distinguish
  // this from "never asked" so we can tell the user instead of silently
  // reverting to the trigger button (which invites a re-click + re-charge).
  const recommendRanForCurrentScript =
    recommendScript !== null && !recommendationsStale && !isRecommending;
  const recommendEmpty =
    recommendRanForCurrentScript &&
    !recommendFailed &&
    recommendations?.length === 0;

  const triggerRecommend = () => {
    if (!requireAuth()) return;
    if (needsBillingSetup) {
      showGate();
      return;
    }
    const text = (script ?? sequence?.script ?? '').trim();
    if (text.length < 3) return;
    // Same script after an error/empty run: refetch instead of no-op setState.
    if (recommendScript === text) {
      void refetchRecommendations();
      return;
    }
    setRecommendScript(text);
  };

  const handleCancel = onCancel;

  const [showStopAlert, setShowStopAlert] = useState(false);
  const [stopAlertMode, setStopAlertMode] = useState<'generate' | 'edit'>(
    'generate'
  );

  // Takes the settings explicitly: the stop-at dialog confirms and fires in
  // one tick, before its setState lands, so reading the closure would send
  // the pre-dialog mode and model list (#1408).
  const executeRegeneration = (
    run: Pick<
      typeof genSettings,
      'stopAt' | 'generateStartFrames' | 'videoModels'
    > = genSettings
  ) => {
    const { stopAt: runUntil, generateStartFrames, videoModels } = run;
    if (runNeedsFunds({ stopAt: runUntil, generateStartFrames })) {
      // A free slot left but the run is off the free terms: say which (#2390).
      const refusal =
        freeSequencesLeft > 0
          ? freeSketchRefusal({
              stopAt: runUntil,
              generateStartFrames,
              script: script ?? baseScript ?? '',
            })
          : null;
      showGate('manual', refusal ?? undefined);
      return;
    }
    const flags = flagsFromStopAt(runUntil);
    // sequence_generated is captured server-side in createSequences (#1088)
    // so dashboard + public API both feed #product-alerts once.
    const payload = {
      title: undefined,
      organizationId,
      script: script ?? baseScript ?? '',
      styleId: styleId || sequence?.styleId || undefined,
      aspectRatio,
      resolution,
      analysisModels,
      imageModels,
      videoModels,
      videoModel: videoModels[0] ?? DEFAULT_VIDEO_MODEL,
      stopAt: runUntil,
      autoGenerateMotion: flags.autoGenerateMotion,
      autoGenerateMusic: flags.autoGenerateMusic,
      generateStartFrames,
      generateVoices,
      // The choice, gated on the route only: a sequence started on a model
      // without a draft mode still drafts once one is picked. The server
      // ignores it for a model that has none.
      draftMotion: draftMotion && viaAvailability.byteplus,
      musicModel: audioModels[0] ?? DEFAULT_MUSIC_MODEL,
      audioModels,
      targetDurationSeconds: enhancedTarget ?? undefined,
      suggestedLocationIds:
        selectedLocationIds.length > 0 ? selectedLocationIds : undefined,
      // Every pick is cast; the picker shows each one, a deleted one included.
      castCharacterIds:
        castCharacterIds.length > 0 ? castCharacterIds : undefined,
      elementUploads:
        draftElements.length > 0
          ? draftElements.map((el) => ({
              tempPath: el.tempPath,
              tempPublicUrl: el.tempPublicUrl,
              filename: el.filename,
              token: el.token,
              description: el.description,
              consistencyTag: el.consistencyTag,
            }))
          : undefined,
      sourceSequenceId: isEditing ? sequence.id : undefined,
    };
    // Leave the composer on this tick (#1601). Create runs on
    // `/sequences/new/scenes`; that page replace()s in the real id.
    if (peekCreatingSequence()) return;
    parkCreatingSequence({
      payload,
      script: payload.script,
      stopAt: runUntil,
      generateStartFrames,
    });
    void navigate({ to: '/sequences/new/scenes' });
  };

  const requestGenerate = () => {
    // Remembered paid stop + no credits: open the slider instead of firing
    // Generate (the credit gate still runs on confirm).
    if (savedSettings.rememberStopAt && !runNeedsFunds(genSettings)) {
      executeRegeneration();
      return;
    }
    setStopAlertMode('generate');
    setShowStopAlert(true);
  };

  const handleSubmit = async (event?: React.FormEvent<HTMLFormElement>) => {
    if (event) {
      event.preventDefault();
    }

    const scriptText = (script ?? baseScript ?? '').trim();
    if (!(styleId || sequence?.styleId) || analysisModels.length === 0) return;

    // Empty is the first-run default (#1255) and Generate stays live on it
    // (#1393): logged out that click is worth a login prompt, logged in it
    // hands over to Enhance — which writes a script from nothing — by opening
    // its popover, so the duration controls are in front of the user before
    // anything is written. Copying an existing sequence has nothing to offer.
    if (!scriptText) {
      if (isEditing) return;
      posthog.capture('empty_prompt_generate_clicked', {
        surface: 'script',
        authenticated: isAuthenticated,
      });
      if (!requireAuth()) {
        markPendingIntent('generate');
        return;
      }
      setEnhancePopoverOpen(true);
      return;
    }

    // Anonymous visitors can compose a draft, but generating prompts a login.
    // Typed text and Shuffle/Try samples persist to localStorage and restore
    // after sign-in (#1384).
    // Remember the click too, so the resume effect below continues this exact
    // step (nudge, billing gate, generation) once sign-in completes (#1187).
    if (!requireAuth()) {
      if (!isEditing) markPendingIntent('generate');
      return;
    }

    if (isEditing) {
      if (savedSettings.rememberStopAt) {
        setEnhance('showRegenerateConfirm', true);
        return;
      }
      requestGenerate();
      return;
    }

    // Generate was clicked on an untouched sample — capture the intent even
    // when the enhance nudge takes over from here (#1187).
    if (sampleStyleId) {
      posthog.capture('sample_script_generated', { style_id: sampleStyleId });
    }

    if (!canUndoEnhance && scriptText.length < SCRIPT_SHORT_THRESHOLD) {
      setEnhance('showEnhanceNudge', true);
      return;
    }

    requestGenerate();
  };

  const previousScriptRef = useRef<string>('');
  const enhanceAbortRef = useRef<AbortController | null>(null);

  /**
   * Enhance, and — on an empty composer — write the script in the first place
   * (#1393). One call either way: nothing to expand means invent, in the
   * selected style or in any genre at all when Match script is selected.
   */
  const handleEnhance = async () => {
    // Enhancing runs an AI model on the server — gate it behind login too.
    // Remember the click so post-auth resume continues Enhance, not Generate,
    // and so we don't dump a first-time user on the empty sequences list
    // (#1286).
    if (!requireAuth()) {
      if (!isEditing) markPendingIntent('enhance');
      return;
    }

    const sourceScript = scriptValue.trim();
    const invent = sourceScript.length === 0;
    posthog.capture('script_enhanced', {
      target_duration: targetDuration,
      script_length: sourceScript.length,
      aspect_ratio: aspectRatio,
      resolution,
      invent,
    });
    // Enhancing rewrites the text — it stops being an untouched sample.
    setSampleStyleId(null);
    setThinkingText('');
    setThinkingActive(true);
    setEnhanceUI((s) => ({ ...s, isEnhancing: true, error: null }));
    previousScriptRef.current = sourceScript;
    setScript('');

    const abortController = new AbortController();
    enhanceAbortRef.current = abortController;

    try {
      const selectedStyle = styles.find((s) => s.id === styleId);
      // Create flow holds elements in local draft state; an existing sequence
      // holds them in the DB (loaded as `mentionElements`). Feed whichever
      // applies so enhance-on-existing-sequence ("Generate Copy") attaches the
      // sequence's elements + reference images, not an empty list.
      const enhanceElements = mentionSequenceId
        ? (mentionElements ?? [])
        : draftElements;
      let accumulated = '';
      for await (const chunk of await enhanceScriptStreamFn({
        data: {
          script: sourceScript,
          invent,
          targetDuration,
          videoModel: videoModels[0] ?? DEFAULT_VIDEO_MODEL,
          analysisModel: analysisModels[0],
          aspectRatio,
          ...toEnhanceInputs({
            style: selectedStyle,
            elements: enhanceElements,
          }),
        },
      })) {
        if (abortController.signal.aborted) break;
        if (chunk.reasoning) {
          setThinkingText((t) => t + chunk.reasoning);
          continue;
        }
        if (chunk.replace) {
          setThinkingActive(false);
          accumulated = chunk.delta;
          setScript(accumulated);
          continue;
        }
        if (!chunk.delta) continue;
        // First script token — the thinking pass is over, and the bar goes.
        if (!accumulated) setThinkingActive(false);
        accumulated += chunk.delta;
        setScript(accumulated);
      }
      setEnhance('canUndoEnhance', true);
      setEnhancedTarget(targetDuration);
      // Charge lands when the stream finishes — keep the credit chip in sync
      // even if the billing SSE is delayed or dropped on this request path.
      void queryClient.invalidateQueries({
        queryKey: [...BILLING_BALANCE_KEY],
      });
      void queryClient.invalidateQueries({
        queryKey: [...BILLING_TRANSACTIONS_KEY],
      });
    } catch (error) {
      if (!abortController.signal.aborted) {
        setEnhance('error', errorMessage(error, 'Failed to enhance script'));
        setScript(previousScriptRef.current);
      }
    } finally {
      enhanceAbortRef.current = null;
      setThinkingActive(false);
      setEnhance('isEnhancing', false);
    }
  };

  const handleStopEnhance = () => {
    enhanceAbortRef.current?.abort();
  };

  const handleUndoEnhance = () => {
    setScript(previousScriptRef.current);
    setEnhance('canUndoEnhance', false);
    setEnhancedTarget(null);
  };

  useEffect(() => {
    if (!isEnhancing) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.metaKey && e.key === '.')) {
        e.preventDefault();
        handleStopEnhance();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isEnhancing]);

  // Everything Generate needs except the script itself — an empty script is a
  // live click that routes to login or "what should we make?" (#1393).
  const isReady =
    Boolean(styleId || sequence?.styleId) && analysisModels.length > 0;

  const isSubmitting = peekCreatingSequence() !== null;
  const isDisabled =
    !isReady || isSubmitting || isEnhancing || isElementBusy || isCastBusy;

  const isMobile = useIsMobile();
  const [referencesSheetOpen, setReferencesSheetOpen] = useState(false);
  const referenceCount =
    (isEditing ? 0 : castCharacterIds.length) +
    selectedLocationIds.length +
    (isEditing ? 0 : draftElements.length);
  // What a character or location made in the pickers is rendered as.
  const newReferenceRendering = () =>
    renderingOfStyle(
      selectedStyle ? parseStyleConfig(selectedStyle.config) : null
    );
  const referenceSelectors = (
    <>
      {/* A sequence that exists is cast on its Cast tab and with `@`. */}
      {!isEditing && (
        <CastSelector
          characters={isAuthenticated ? libraryCharacters : []}
          signedOut={!isAuthenticated}
          failed={libraryCharactersFailed}
          selectedIds={castCharacterIds}
          onSelectionChange={(v) =>
            setSelections((s) => ({ ...s, castCharacterIds: v }))
          }
          disabled={loading}
          rendering={newReferenceRendering}
          onImagesPendingChange={setIsCastBusy}
        />
      )}
      <LocationSuggestionSelector
        rendering={newReferenceRendering}
        locations={isAuthenticated ? organizationLocations : []}
        signedOut={!isAuthenticated}
        failed={organizationLocationsFailed}
        selectedLocationIds={selectedLocationIds}
        onSelectionChange={(v) =>
          setSelections((s) => ({ ...s, locationIds: v }))
        }
        disabled={loading}
      />
      {/* `isEditing = !!sequence?.id`; the `?.` mirrors that derivation for narrowing on `sequence.id` below. */}
      {/* oxlint-disable-next-line typescript/no-unnecessary-condition */}
      {isEditing && sequence?.id ? (
        <ElementSelector
          ref={elementSelectorRef}
          sequenceId={sequence.id}
          disabled={loading}
          onElementBusyChange={setIsElementBusy}
        />
      ) : (
        <ElementSelector
          ref={elementSelectorRef}
          draftElements={draftElements}
          onDraftElementsChange={setDraftElements}
          onDraftTokenRename={handleDraftTokenRename}
          disabled={loading}
          onElementBusyChange={setIsElementBusy}
        />
      )}
    </>
  );
  // Resume a Generate click the sign-in gate interrupted (#1187): once the
  // user is authenticated and the composer is ready again (draft restored, or
  // the pristine sample re-seeded), re-run the submit flow so the next step —
  // enhance nudge, billing gate, generation — continues without a second
  // click. Covers both the in-dialog OTP sign-in (no remount) and the OAuth
  // round-trip (fresh mount). Ref'd so the effect calls the fresh closure.
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;
  const handleEnhanceRef = useRef(handleEnhance);
  handleEnhanceRef.current = handleEnhance;
  const resumeTriedRef = useRef(false);
  useEffect(() => {
    if (isEditing || loading || !isAuthenticated) return;
    if (resumeTriedRef.current) return;
    if (!draftLoaded || !isReady || isSubmitting || isEnhancing) return;
    resumeTriedRef.current = true;
    const intent = takePendingIntent();
    if (intent === 'generate') void handleSubmitRef.current();
    else if (intent === 'enhance') void handleEnhanceRef.current();
  }, [
    isEditing,
    loading,
    isAuthenticated,
    draftLoaded,
    isReady,
    isSubmitting,
    isEnhancing,
  ]);

  const scriptValue = script ?? baseScript ?? '';
  const primaryVideoModel = videoModels[0] ?? DEFAULT_VIDEO_MODEL;
  const { ref: textareaRef } = useAutoScroll<HTMLDivElement>({
    enabled: isEnhancing,
    content: scriptValue,
  });

  // Transparent pricing under Generate (#1140). Computed on the server so
  // the dialog does not ship the estimator; the dialog quotes the selected
  // slice.
  const draftEstimateBase = {
    script: scriptValue,
    imageModels,
    videoModels,
    audioModels,
    aspectRatio,
    resolution,
    draftMotion: draftFirst,
    targetDurationSeconds: enhancedTarget ?? undefined,
  };
  // The scope line names the current stop-at, and the estimate matches it.
  const storyboardCostEstimate = useDraftGenerationEstimate({
    ...draftEstimateBase,
    stopAt,
    generateStartFrames,
    generateVoices,
  });
  const generateScopeLabel = runScopeLabel(stopAt, {
    generateStartFrames,
    generateVoices,
    draftFirst,
  });

  // Nothing written yet: Enhance writes the script instead of expanding one
  // (#1393), so it stays live at any length and says which job it is doing.
  // "Invent" says it writes something new, which keeps it distinct from
  // "Surprise me" over by the styles, which swaps in a canned sample rather
  // than writing anything (#1481).
  const enhanceInvents = scriptValue.trim().length === 0;
  const enhanceLabel = enhanceInvents ? 'Invent script' : 'Enhance Script';
  // Match script (the default) passes no style to the enhancer, so the draft
  // really is any genre at all.
  const inventStyleName = styles.find((s) => s.id === styleId)?.name;

  const enhanceControls = (
    <>
      {canUndoEnhance && !isEnhancing && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
          onClick={handleUndoEnhance}
        >
          <Undo2 className="size-3.5" />
          Undo
        </Button>
      )}
      {isEnhancing ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
          onClick={handleStopEnhance}
        >
          <span className="relative size-5">
            <Loader2 className="absolute inset-0 size-5 animate-spin" />
            <Square className="absolute inset-[5px] size-[10px] fill-current" />
          </span>
          Stop
        </Button>
      ) : (
        <Popover open={enhancePopoverOpen} onOpenChange={setEnhancePopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={isSubmitting}
            >
              <Sparkles className="size-3.5 text-primary" />
              {enhanceLabel}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" side="top" className="w-auto">
            <div className="flex flex-col gap-3">
              <p className="text-sm font-medium">Target video duration</p>
              <ToggleGroup
                type="single"
                value={String(targetDuration)}
                onValueChange={(v) => {
                  if (v) setTargetDuration(Number(v));
                }}
                variant="outline"
                size="sm"
                spacing={0}
              >
                {TARGET_DURATION_PRESETS.map((preset) => (
                  <ToggleGroupItem key={preset.value} value={preset.value}>
                    {preset.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {enhanceInvents ? (
                <p className="max-w-xs text-xs text-muted-foreground">
                  {inventStyleName
                    ? `An original ${inventStyleName} script, yours to edit.`
                    : 'An original script, any genre, yours to edit.'}
                </p>
              ) : (
                <DurationFitHint
                  videoModel={primaryVideoModel}
                  script={scriptValue}
                />
              )}
              {briefRequestsUnrenderableText(scriptValue) ? (
                <p className="max-w-xs text-xs text-muted-foreground">
                  {TITLE_CARD_NOTE}
                </p>
              ) : null}
              <Button
                type="button"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  setEnhancePopoverOpen(false);
                  void handleEnhance();
                }}
              >
                <Sparkles className="size-3.5" />
                {enhanceInvents ? 'Draft it' : 'Enhance'}
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      )}
    </>
  );

  return (
    <PremiumCard
      className={cn(
        'relative flex flex-col min-h-0 max-h-full',
        flat && 'border-none',
        className
      )}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* A script nothing has saved yet reaches the assistant as text, and
          the assistant writes back the way Enhance does: Undo restores (#2155).
          An empty editor registers too, so "write me a script" has a place to land. */}
      {!isEditing && (
        <AssistantContextItem
          item={{
            kind: 'draft_script',
            id: 'draft',
            label: 'Unsaved script',
            text: scriptValue.slice(0, 50_000),
          }}
          onReplace={(text) => {
            previousScriptRef.current = scriptValue;
            setScript(text);
            setEnhance('canUndoEnhance', true);
          }}
        />
      )}
      {isDraggingFiles && (
        <div className="pointer-events-none absolute inset-2 z-50 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-primary/60 bg-background/80 backdrop-blur-sm">
          <ImagePlus className="size-10 text-primary" />
          <p className="text-base font-medium">
            Drop images to add as elements
          </p>
          <p className="text-xs text-muted-foreground">
            They'll be referenced by UPPERCASE tokens in your script
          </p>
        </div>
      )}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col min-h-0 max-h-full"
      >
        {/* Control bar. Below md the three reference selectors fold into one
            References sheet; md+ shows Cast / Locations / Elements inline. */}
        <CardHeader className="shrink-0 flex flex-row items-center md:flex-col md:items-start lg:flex-row justify-between gap-3 px-6 py-4 border-b border-border/50 bg-card/40 short-h:py-2">
          <GenerationSettings
            aspectRatio={aspectRatio}
            resolution={resolution}
            analysisModels={analysisModels}
            imageModels={imageModels}
            videoModels={videoModels}
            generateStartFrames={generateStartFrames}
            audioModels={audioModels}
            onAspectRatioChange={(v) => updateGen('aspectRatio', v)}
            onResolutionChange={(v) => updateGen('resolution', v)}
            onAnalysisModelsChange={(v) => updateGen('analysisModels', v)}
            onImageModelsChange={(v) => updateGen('imageModels', v)}
            onVideoModelsChange={(v) => updateGen('videoModels', v)}
            onAudioModelsChange={(v) => updateGen('audioModels', v)}
            resolutionLockNote={
              draftFirst ? 'Drafts render at 480p, finals at 1080p' : null
            }
            disabled={loading}
            styleCategory={styleCategory}
          />
          {/* The selectors own their dialogs and the element ref, so they
              mount exactly once: inline on md+, inside the sheet below it.
              Visibility is CSS; only the mount point follows the hook. */}
          <div className="hidden md:flex items-center gap-2 min-h-10">
            {!isMobile && referenceSelectors}
          </div>
          <Sheet
            open={referencesSheetOpen}
            onOpenChange={setReferencesSheetOpen}
          >
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                className="md:hidden gap-1.5 shrink-0"
              >
                <Library className="size-3.5" />
                References
                {referenceCount > 0 && (
                  <span className="ml-1 rounded-full bg-primary/10 px-1.5 text-xs">
                    {referenceCount}
                  </span>
                )}
              </Button>
            </SheetTrigger>
            <SheetContent side="bottom" className="px-4 pb-6">
              <SheetHeader className="px-0">
                <SheetTitle>
                  {isEditing
                    ? 'Locations & elements'
                    : 'Cast, locations & elements'}
                </SheetTitle>
                <SheetDescription>
                  {isEditing
                    ? 'Pin locations, or add reference images.'
                    : 'Cast characters, pin locations, or add reference images.'}{' '}
                  Anything you skip is extracted from the script.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col items-start gap-3">
                {isMobile && referenceSelectors}
              </div>
            </SheetContent>
          </Sheet>
        </CardHeader>

        {/* Holds the script alone; the enhance row, style grid and footer are
            pinned below (outside), so long scripts scroll inside the editor
            (editor floor, see the wrapper below) with the chrome fixed.
            overflow-y-auto is a fallback for viewports too short for even the
            editor floor + Sample-script row — it only engages then. */}
        <CardContent className="min-h-0 @container flex flex-col gap-4 px-6 pt-6 pb-4 overflow-y-auto overscroll-contain overflow-x-hidden short-h:gap-2 short-h:pt-3 short-h:pb-2">
          {/* Shows during the reasoning pass — i.e. while enhancing but before
              any enhanced text has streamed back. Carries the model's own
              reasoning when it sent any (collapsed; see ThinkingBar), and is a
              status-only bar for the models that return none. */}
          <ThinkingBar
            active={thinkingActive || (isEnhancing && !scriptValue)}
            text={thinkingText || undefined}
            className="shrink-0"
          />
          {/* Label only while a sample is in the box — empty composers keep
              this row off so the placeholder is the instruction (#1255). */}
          {!isEditing && sampleStyleId ? (
            <p className="hidden shrink-0 text-xs text-muted-foreground md:block short-h:hidden">
              Sample script — make it yours, or hit Generate to see it come to
              life.
            </p>
          ) : null}
          {/* Grows with content above the editor floor until the card hits
              max-h-full, then the editor scrolls. min-h-20/28 is the floor so
              an empty composer cannot shrink to 0, and SSR matches the
              hydrated empty height (#1255). */}
          <div className="flex min-h-20 flex-1 flex-col md:min-h-28">
            <ScriptEditor
              ref={textareaRef}
              editorRef={scriptEditorRef}
              value={scriptValue}
              onValueChange={(val) => {
                setScript(val);
                // Only user edits emit here (prop-driven setContent doesn't),
                // so typing claims the sample as the user's own script.
                if (sampleStyleId) setSampleStyleId(null);
                if (canUndoEnhance) setEnhance('canUndoEnhance', false);
              }}
              maxLength={50000}
              placeholder={COMPOSER_SCRIPT_PLACEHOLDER}
              disabled={loading || isDerivedScript}
              showCharacterCount={false}
              mentionItems={mentionItems}
              onMentionSelect={onMentionSelect}
            />
          </div>
          {enhanceError && (
            <p className="text-sm text-destructive">{enhanceError}</p>
          )}
        </CardContent>

        {/* Pinned between the scrolling script and the Generate footer (#1187):
            the style row and tiles must never scroll away — or half-clip —
            behind a long script. */}
        <div className="shrink-0 flex flex-col gap-2 px-6 pb-3 sm:gap-3 sm:pb-6 short-h:gap-2 short-h:pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <StyleCategorySelect
              styles={styles}
              value={styleCategoryFilter}
              onChange={handleStyleCategoryChange}
              disabled={loading || isLoadingStyles}
              onRecommend={triggerRecommend}
              recommendDisabled={
                loading || currentScriptText.length < 3 || isRecommending
              }
              recommendLabel={recommendButtonLabel}
              isRecommending={isRecommending}
            />
            {/* Sits with the style controls: it picks a random style and its
                sample, so it belongs beside the category filter, not with the
                script tools (#1481). */}
            {!isEditing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={loading || isEnhancing || isSubmitting || !canShuffle}
                onClick={requestShuffle}
              >
                <Shuffle className="size-3.5" />
                Surprise me
              </Button>
            )}
            {/* CSS-only placement so SSR and hydration match — no useIsMobile
                gate (that hid Enhance until the client effect ran). */}
            <div className="ml-auto flex items-center gap-1">
              {/* The new page registers the draft as a chip and the script
                  page's route names the sequence, so no context here. A
                  highlighted passage becomes the ask (#2155). */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loading}
                // Keep the editor's selection: a focus move would drop it
                // before the click reads it.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  // A selection is a chip, not a request: the user says what
                  // to do with it.
                  const selected = document.getSelection()?.toString().trim();
                  openAssistant({
                    context: selected
                      ? [
                          {
                            kind: 'selection',
                            id: 'selection',
                            label: 'Selected passage',
                            text: selected.slice(0, 50_000),
                          },
                        ]
                      : [],
                  });
                }}
              >
                Chat about this
              </Button>
              {enhanceControls}
              <VoiceInputButton
                label="script"
                variant="outline"
                size="icon-sm"
                disabled={loading || isEnhancing || isDerivedScript}
                {...scriptVoice}
              />
            </div>
          </div>
          <StyleSelector
            styles={styles}
            selectedStyleId={styleId || sequence?.styleId || null}
            onStyleSelect={handleStyleSelect}
            loading={isLoadingStyles}
            recommendations={activeRecommendations}
            recommendationsLoading={isRecommending && !recommendationsStale}
            categoryFilter={styleCategoryFilter}
            autoSelected={autoStyleSelected}
            onSelectAuto={() => handleStyleSelect(AUTO_STYLE_ID)}
            // Create mode only — an analysed sequence's derived script must
            // not be swapped for a sample (same gate as the Shuffle row).
            onTryStyle={isEditing ? undefined : requestTryStyle}
          />
          {(recommendEmpty || recommendFailed) && (
            <p className="text-xs text-muted-foreground">
              {recommendFailed
                ? "Couldn't suggest styles — try again or pick one below."
                : 'No standout matches — try again or pick a style below.'}
            </p>
          )}
        </div>

        <CardFooter className="shrink-0 flex-col gap-4 border-t border-border/30 bg-transparent px-6 py-3 sm:py-4">
          {/* Footer row - stacks on mobile, inline on desktop */}
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Meta info - hidden on mobile */}
            <div className="hidden sm:flex items-center gap-4">
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <KbdGroup>
                  <Kbd>⌘</Kbd>
                  <span className="text-muted-foreground">+</span>
                  <Kbd>⏎</Kbd>
                </KbdGroup>
                <span className="ml-1">to generate</span>
              </span>
            </div>

            {/* Action buttons + cost: one right-aligned column so ~$ and
                "N copies" sit under Generate / Generate Copy, not the row. */}
            <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:items-end">
              <div className="flex flex-row items-center justify-end gap-3">
                {sequence?.id && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleCancel}
                  >
                    Cancel
                  </Button>
                )}
                {!isEditing && isAuthenticated && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      blankSequence.isPending ||
                      !(styleId || sequence?.styleId) ||
                      analysisModels.length === 0
                    }
                    onClick={() => {
                      if (!requireAuth()) return;
                      blankSequence.mutate();
                    }}
                  >
                    {blankSequence.isPending ? 'Starting…' : 'Start blank'}
                  </Button>
                )}
                {/* Signed out it is an outline button and opens sign-in (#2372). */}
                <Button
                  type="submit"
                  disabled={isDisabled}
                  aria-label={
                    isAuthenticated ? undefined : 'Sign in to Generate'
                  }
                  variant={isAuthenticated ? 'default' : 'outline'}
                  className={cn(
                    'group relative px-6 font-semibold tracking-wide overflow-hidden',
                    isAuthenticated &&
                      'bg-linear-to-r from-primary to-primary/80 hover:from-primary/90 hover:to-primary/70 text-primary-foreground shadow-lg shadow-primary/20 hover:shadow-primary/30'
                  )}
                >
                  <span className="relative z-10">
                    <InButtonCost
                      estimate={
                        isAuthenticated && !freeSketch
                          ? storyboardCostEstimate
                          : null
                      }
                      onPrimary={isAuthenticated}
                      hideLoggedOutPrice
                      amountWidth={
                        includesStage(stopAt, 'motion') ? 'double' : 'single'
                      }
                    >
                      {isSubmitting || isElementBusy || isCastBusy ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <GenerateSequenceIcon className="size-4" />
                      )}
                      {isSubmitting
                        ? 'Generating…'
                        : isElementBusy
                          ? 'Analyzing elements…'
                          : isCastBusy
                            ? 'Adding character images…'
                            : isEditing
                              ? 'Generate Copy'
                              : 'Generate'}
                    </InButtonCost>
                  </span>
                  {/* Shine effect */}
                  <div className="absolute inset-0 bg-linear-to-r from-transparent via-white/20 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-700 pointer-events-none" />
                </Button>
              </div>
              <button
                type="button"
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground sm:text-right"
                onClick={() => {
                  setStopAlertMode('edit');
                  setShowStopAlert(true);
                }}
              >
                {generateScopeLabel}
              </button>
              <span className="hidden text-xs text-muted-foreground sm:block sm:text-right">
                {freeSketch
                  ? `Free animatic, ${freeSequencesLeft} of ${FREE_SEQUENCE_LIMIT} left: up to dialogue, ${FREE_SCRIPT_MAX_CHARS.toLocaleString('en')} characters, on Turbo models`
                  : isEditing
                    ? analysisModels.length === 1
                      ? '1 copy will be created'
                      : `${analysisModels.length} copies will be created`
                    : analysisModels.length === 1
                      ? '1 sequence will be created'
                      : `${analysisModels.length} sequences will be created`}
              </span>
            </div>
          </div>
        </CardFooter>
      </form>
      <AlertDialog
        open={showRegenerateConfirm}
        onOpenChange={(v) => setEnhance('showRegenerateConfirm', v)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Generate a copy of this sequence?
            </AlertDialogTitle>
            <AlertDialogDescription>
              A copy will be created from this script. Your original sequence
              won't change.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setEnhance('showRegenerateConfirm', false);
                requestGenerate();
              }}
            >
              Generate Copy
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={showEnhanceNudge}
        onOpenChange={(v) => setEnhance('showEnhanceNudge', v)}
      >
        <AlertDialogContent
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              setEnhance('showEnhanceNudge', false);
              void handleEnhance();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              Your script is just a starting point
            </AlertDialogTitle>
            <AlertDialogDescription>
              Short scripts produce simpler sequences. Enhance your script to
              create a detailed screenplay with visual descriptions, camera
              directions, and scene breakdowns — tailored to your selected
              style.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2 py-2">
            <p className="text-sm font-medium">Target video duration</p>
            <ToggleGroup
              type="single"
              value={String(targetDuration)}
              onValueChange={(v) => {
                if (v) setTargetDuration(Number(v));
              }}
              variant="outline"
              size="sm"
              spacing={0}
            >
              {TARGET_DURATION_PRESETS.map((preset) => (
                <ToggleGroupItem key={preset.value} value={preset.value}>
                  {preset.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <DurationFitHint
              videoModel={primaryVideoModel}
              script={scriptValue}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <div className="flex-1" />
            <AlertDialogAction
              className={buttonVariants({ variant: 'secondary' })}
              onClick={() => {
                setEnhance('showEnhanceNudge', false);
                requestGenerate();
              }}
            >
              Generate As-Is
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                setEnhance('showEnhanceNudge', false);
                void handleEnhance();
              }}
            >
              <Sparkles className="size-3.5" />
              Enhance Script
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <GenerationStopAlert
        open={showStopAlert}
        onOpenChange={setShowStopAlert}
        stopAt={stopAt}
        generateStartFrames={generateStartFrames}
        generateVoices={generateVoices}
        draftMotion={draftMotion}
        offerDraftMotion={offerDraftMotion}
        remember={savedSettings.rememberStopAt}
        confirmLabel={
          stopAlertMode === 'edit'
            ? 'Save'
            : isEditing
              ? 'Generate Copy'
              : 'Generate'
        }
        description={
          isEditing
            ? "A copy will be created from this script. Your original sequence won't change."
            : undefined
        }
        estimateBase={draftEstimateBase}
        onConfirm={({
          stopAt: nextStopAt,
          generateStartFrames: nextStartFrames,
          draftMotion: nextDraft,
          remember,
        }) => {
          const next = withStartFrames(
            {
              ...genSettings,
              stopAt: nextStopAt,
              draftMotion: nextDraft,
            },
            nextStartFrames
          );
          setGenSettings(next);
          saveSettings({
            stopAt: nextStopAt,
            rememberStopAt: remember,
            draftMotion: nextDraft,
          });
          setShowStopAlert(false);
          if (stopAlertMode === 'generate') {
            executeRegeneration(next);
          }
        }}
      />
      <AlertDialog
        open={sampleReplaceConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setSampleReplaceConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your script?</AlertDialogTitle>
            <AlertDialogDescription>
              {sampleReplaceConfirm?.kind === 'try'
                ? "This swaps in the style's sample script. What you've written here will be replaced."
                : "Surprise me swaps in a sample script for a random style. What you've written here will be replaced."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my script</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pending = sampleReplaceConfirm;
                setSampleReplaceConfirm(null);
                if (pending?.kind === 'try') handleTrySample(pending.styleId);
                else handleShuffleSample();
              }}
            >
              {sampleReplaceConfirm?.kind === 'try' ? (
                <Wand2 className="size-3.5" />
              ) : (
                <Shuffle className="size-3.5" />
              )}
              <span>Replace</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PremiumCard>
  );
};
