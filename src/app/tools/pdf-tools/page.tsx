"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import {
  Undo2,
  Redo2,
  MousePointer2,
  Hand,
  Type,
  ImagePlus,
  Stamp,
  Highlighter,
  Underline,
  PenTool,
  StickyNote,
  Square,
  Circle,
  ArrowUpRight,
  Check,
  X,
  Calendar,
  FileSignature,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  RotateCw,
  RotateCcw,
  Copy,
  Trash2,
  Plus,
  LayoutGrid,
  ScrollText,
  Sparkles,
  Share2,
  Download,
  Lock,
  Bold,
  Italic,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Upload,
  Maximize2,
  CheckCircle2,
  Scissors,
  FileOutput,
  Eraser,
  Hash,
  Minimize2,
  EyeOff,
  HardDrive,
  FolderOpen,
  Save,
  FilePlus2,
  FileUp,
  Sun,
  Moon,
} from 'lucide-react';

type WorkflowMode = 'edit' | 'annotate' | 'fill' | 'organize' | 'convert';
type SubTool =
  | 'select'
  | 'hand'
  | 'edit_text'
  | 'add_text'
  | 'add_image'
  | 'watermark'
  | 'highlight'
  | 'underline'
  | 'pen'
  | 'note'
  | 'rect'
  | 'circle'
  | 'redact'
  | 'sign'
  | 'initials'
  | 'textbox'
  | 'check'
  | 'cross'
  | 'date';

type LeftTab = 'pages' | 'annotations' | 'outline';
type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';
type PageNumberFormat = 'none' | 'Page 1 of N' | '1 / N' | '1';

interface DocObject {
  id: string;
  pageId: string;
  kind:
    | 'text'
    | 'field'
    | 'highlight'
    | 'underline'
    | 'rect'
    | 'circle'
    | 'redact'
    | 'note'
    | 'stamp'
    | 'signature'
    | 'image'
    | 'pen';
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  placeholder?: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  opacity: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  filled?: boolean;
  imageUrl?: string;
  svgPath?: string;
  strokeWidth?: number;
}

interface DocPage {
  id: string;
  label: string;
  rotation: number;
  heading: string;
  sectionTag: string;
  outlineTitle: string;
  bgImageUrl?: string;
  sourcePdfId?: string;
  sourcePageIndex?: number;
}

interface SavedDocEntry {
  id: string;
  title: string;
  updatedAt: string;
  pageCount: number;
  dataJson: string;
}

const LOCAL_SAVED_DOCS_KEY = 'adins_pdf_saved_docs_v1';

function loadPdfJsLib() {
  if (typeof window !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  }
  return pdfjsLib;
}

const INITIAL_PAGES: DocPage[] = [];

const INITIAL_OBJECTS: DocObject[] = [];

const SAVED_SWATCHES = ['#0F172A', '#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EF4444', '#27253A', '#64748B'];

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.06, 0.09, 0.16];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function formatPageNumberLabel(fmt: PageNumberFormat, idx: number, total: number): string {
  if (fmt === 'none') return '';
  if (fmt === '1') return `${idx + 1}`;
  if (fmt === '1 / N') return `${idx + 1} / ${total}`;
  return `Page ${idx + 1} of ${total}`;
}

export default function NextGenPdfWorkspacePage() {
  const [docTitle, setDocTitle] = useState('Untitled Document.pdf');
  const [editingTitle, setEditingTitle] = useState(false);
  const [saveLabel, setSaveLabel] = useState('Empty workspace');
  const [mode, setMode] = useState<WorkflowMode>('edit');
  const [activeTool, setActiveTool] = useState<SubTool>('select');
  const [compressQuality, setCompressQuality] = useState<number>(0.65);
  const [pageRangeInput, setPageRangeInput] = useState('');
  const [isDark, setIsDark] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [railCollapsed, setRailCollapsed] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTab>('pages');
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [pages, setPages] = useState<DocPage[]>(INITIAL_PAGES);
  const [objects, setObjects] = useState<DocObject[]>(INITIAL_OBJECTS);
  const [history, setHistory] = useState<Array<{ pages: DocPage[]; objects: DocObject[] }>>([]);
  const [future, setFuture] = useState<Array<{ pages: DocPage[]; objects: DocObject[] }>>([]);

  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [gridView, setGridView] = useState(false);
  const [selectedGridPages, setSelectedGridPages] = useState<string[]>([]);
  const [highlightFields, setHighlightFields] = useState(true);
  const [showFieldsBanner, setShowFieldsBanner] = useState(true);
  const [showColorPopover, setShowColorPopover] = useState(false);
  const [spectrumHex, setSpectrumHex] = useState('#2563EB');
  const [strokeWidth, setStrokeWidth] = useState(2.5);

  // Core PDF Suite Controls (Watermark, Page Numbering, Compress, Protect/Scrub, Image->PDF)
  const [watermarkText, setWatermarkText] = useState('');
  const [pageNumFormat, setPageNumFormat] = useState<PageNumberFormat>('Page 1 of N');
  const [footerText, setFooterText] = useState('');
  const [scrubMetadata, setScrubMetadata] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [uploadedPdfBytes, setUploadedPdfBytes] = useState<Uint8Array | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const pdfSourcesRef = useRef<Record<string, Uint8Array>>({});

  // Local PC Saved Docs (100% offline, browser localStorage + .adins-pdf.json file export/import)
  const [localDocs, setLocalDocs] = useState<SavedDocEntry[]>([]);
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [currentLocalDocId, setCurrentLocalDocId] = useState<string | undefined>(undefined);
  const projectFileInputRef = useRef<HTMLInputElement>(null);

  // Signature Pad Modal
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [sigTab, setSigTab] = useState<'draw' | 'type'>('draw');
  const [sigTyped, setSigTyped] = useState('Isuru Sameera');
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigDrawingRef = useRef(false);

  const [spacePressed, setSpacePressed] = useState(false);
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const pageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mergePdfInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imagesToPdfInputRef = useRef<HTMLInputElement>(null);

  const panStateRef = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  const dragObjRef = useRef<{
    active: boolean;
    objId: string;
    mode: 'move' | ResizeHandle;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    pageW: number;
    pageH: number;
  } | null>(null);

  const [penDraft, setPenDraft] = useState<{ pageId: string; points: Array<[number, number]> } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }, []);

  const selectedObj = useMemo(
    () => objects.find((o) => o.id === selectedId) || null,
    [objects, selectedId]
  );

  const fillableFields = useMemo(
    () => objects.filter((o) => o.kind === 'field' || o.kind === 'signature'),
    [objects]
  );
  const filledCount = fillableFields.filter((f) => f.text.trim().length > 0 || Boolean(f.imageUrl)).length;

  const pushHistory = useCallback(
    (nextPages: DocPage[], nextObjects: DocObject[]) => {
      setHistory((prev) => [...prev.slice(-24), { pages, objects }]);
      setFuture([]);
      setPages(nextPages);
      setObjects(nextObjects);
      setSaveLabel('Saved • Modified just now');
    },
    [pages, objects]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setFuture((f) => [{ pages, objects }, ...f]);
    setHistory((h) => h.slice(0, -1));
    setPages(prev.pages);
    setObjects(prev.objects);
  }, [history, pages, objects]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setHistory((h) => [...h, { pages, objects }]);
    setFuture((f) => f.slice(1));
    setPages(next.pages);
    setObjects(next.objects);
  }, [future, pages, objects]);

  const updateObject = useCallback(
    (id: string, patch: Partial<DocObject>, recordHistory = true) => {
      const next = objects.map((o) =>
        o.id === id
          ? {
              ...o,
              ...patch,
              filled: patch.text !== undefined ? patch.text.trim().length > 0 : o.filled,
            }
          : o
      );
      if (recordHistory) {
        pushHistory(pages, next);
      } else {
        setObjects(next);
      }
    },
    [objects, pages, pushHistory]
  );

  const deleteObject = useCallback(
    (id: string) => {
      pushHistory(
        pages,
        objects.filter((o) => o.id !== id)
      );
      if (selectedId === id) setSelectedId(null);
      if (editingTextId === id) setEditingTextId(null);
    },
    [objects, pages, pushHistory, selectedId, editingTextId]
  );

  const scrollToPage = useCallback(
    (idx: number) => {
      setCurrentPageIdx(idx);
      const p = pages[idx];
      if (p && pageRefs.current[p.id]) {
        pageRefs.current[p.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [pages]
  );

  const jumpToNextField = useCallback(() => {
    if (fillableFields.length === 0) return;
    const curIdx = fillableFields.findIndex((f) => f.id === selectedId);
    const next = fillableFields[(curIdx + 1) % fillableFields.length];
    setSelectedId(next.id);
    setEditingTextId(next.id);
    const pIdx = pages.findIndex((p) => p.id === next.pageId);
    if (pIdx >= 0) scrollToPage(pIdx);
  }, [fillableFields, selectedId, pages, scrollToPage]);

  const handleFitToWidth = useCallback(() => {
    const el = canvasScrollRef.current;
    if (!el) return;
    const available = Math.max(320, el.clientWidth - 88);
    setZoom(Math.min(180, Math.max(55, Math.round((available / 740) * 100))));
  }, []);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (panStateRef.current.active && canvasScrollRef.current) {
        const dx = e.clientX - panStateRef.current.startX;
        const dy = e.clientY - panStateRef.current.startY;
        canvasScrollRef.current.scrollLeft = panStateRef.current.scrollLeft - dx;
        canvasScrollRef.current.scrollTop = panStateRef.current.scrollTop - dy;
        return;
      }

      const d = dragObjRef.current;
      if (d && d.active) {
        const dxPct = ((e.clientX - d.startX) / d.pageW) * 100;
        const dyPct = ((e.clientY - d.startY) / d.pageH) * 100;
        if (d.mode === 'move') {
          const nx = Math.max(0, Math.min(96 - d.origW, d.origX + dxPct));
          const ny = Math.max(0, Math.min(96 - d.origH, d.origY + dyPct));
          updateObject(d.objId, { x: nx, y: ny }, false);
        } else {
          let nx = d.origX;
          let ny = d.origY;
          let nw = d.origW;
          let nh = d.origH;
          if (d.mode.includes('e')) nw = Math.max(5, Math.min(95 - d.origX, d.origW + dxPct));
          if (d.mode.includes('s')) nh = Math.max(3, Math.min(95 - d.origY, d.origH + dyPct));
          if (d.mode.includes('w')) {
            const delta = Math.min(d.origW - 5, Math.max(-d.origX, dxPct));
            nx = d.origX + delta;
            nw = d.origW - delta;
          }
          if (d.mode.includes('n')) {
            const delta = Math.min(d.origH - 3, Math.max(-d.origY, dyPct));
            ny = d.origY + delta;
            nh = d.origH - delta;
          }
          updateObject(d.objId, { x: nx, y: ny, w: nw, h: nh }, false);
        }
      }
    };

    const onMouseUp = () => {
      if (panStateRef.current.active) panStateRef.current.active = false;
      if (dragObjRef.current?.active) {
        dragObjRef.current = null;
        setSaveLabel('Saved • Modified just now');
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [updateObject]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setRailCollapsed(false);
        setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !isInput) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) && !isInput) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !isInput) {
        e.preventDefault();
        deleteObject(selectedId);
        return;
      }
      if (e.key === 'Escape') {
        setEditingTextId(null);
        setSelectedId(null);
        setShowColorPopover(false);
        setSigModalOpen(false);
        setSavedModalOpen(false);
      }
      if (e.key === 'Tab' && mode === 'fill' && !isInput) {
        e.preventDefault();
        jumpToNextField();
      }
      if (e.code === 'Space' && !isInput) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo, mode, jumpToNextField, selectedId, deleteObject]);

  const handleRotateAllPages = () => {
    if (pages.length === 0) return;
    pushHistory(
      pages.map((p) => ({ ...p, rotation: (p.rotation + 90) % 360 })),
      objects
    );
    showToast(`Rotated all ${pages.length} page(s) by 90°`);
  };

  const handleSplitAllPages = async () => {
    if (pages.length === 0) return;
    if (pages.length > 15) {
      showToast('Use Split/Extract Range for PDFs over 15 pages');
      return;
    }
    for (let i = 0; i < pages.length; i++) {
      await buildAndDownloadPdf(false, [pages[i]]);
    }
    showToast(`Split into ${pages.length} separate PDF files`);
  };

  const handleReversePages = () => {
    if (pages.length < 2) return;
    pushHistory([...pages].reverse(), objects);
    setCurrentPageIdx(0);
    showToast('Reversed page order');
  };

  const handleExtractRange = () => {
    if (pages.length === 0) return;
    const raw = pageRangeInput.trim();
    if (!raw) {
      showToast('Enter a page range like 1-3, 5');
      return;
    }
    const indices = new Set<number>();
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const dash = trimmed.indexOf('-');
      if (dash > 0) {
        const start = Math.max(1, parseInt(trimmed.slice(0, dash), 10) || 1);
        const end = Math.min(pages.length, parseInt(trimmed.slice(dash + 1), 10) || start);
        for (let i = Math.min(start, end); i <= Math.max(start, end); i++) indices.add(i - 1);
      } else {
        const single = parseInt(trimmed, 10);
        if (single >= 1 && single <= pages.length) indices.add(single - 1);
      }
    }
    const subset = Array.from(indices).sort((a, b) => a - b).map((i) => pages[i]);
    if (subset.length === 0) {
      showToast(`No valid pages in range (1–${pages.length})`);
      return;
    }
    buildAndDownloadPdf(false, subset);
  };

  const handleExportCurrentPagePng = () => {
    const p = pages[currentPageIdx];
    if (!p?.bgImageUrl) {
      showToast('Open a PDF or image page first to export as PNG');
      return;
    }
    const a = document.createElement('a');
    a.href = p.bgImageUrl;
    a.download = `${docTitle.replace(/\.pdf$/i, '')}-page-${currentPageIdx + 1}.png`;
    a.click();
    showToast(`Exported Page ${currentPageIdx + 1} as PNG`);
  };

  const handleModeSwitch = (nextMode: WorkflowMode) => {
    setMode(nextMode);
    setEditingTextId(null);
    setGridView(nextMode === 'organize');
    if (nextMode === 'edit') setActiveTool('select');
    if (nextMode === 'annotate') setActiveTool('highlight');
    if (nextMode === 'fill') setActiveTool('textbox');
  };

  const placeObjectAt = (pageId: string, xPct: number, yPct: number, kind: DocObject['kind'], presetText = '') => {
    const newObj: DocObject = {
      id: `obj-${Date.now()}`,
      pageId,
      kind,
      x: Math.max(4, Math.min(72, xPct)),
      y: Math.max(4, Math.min(86, yPct)),
      w: kind === 'stamp' ? 18 : kind === 'highlight' || kind === 'redact' ? 38 : kind === 'circle' ? 12 : 30,
      h: kind === 'highlight' || kind === 'redact' ? 3.5 : kind === 'note' ? 11 : kind === 'circle' ? 10 : 5.5,
      text: presetText,
      placeholder: kind === 'field' ? 'Enter text' : undefined,
      fontFamily: kind === 'signature' ? 'Georgia' : 'Inter',
      fontSize: kind === 'signature' ? 18 : kind === 'stamp' ? 14 : 13,
      color: kind === 'highlight' ? '#F59E0B' : kind === 'note' ? '#8B5CF6' : kind === 'redact' ? '#0F172A' : spectrumHex || '#0F172A',
      opacity: kind === 'highlight' ? 38 : 100,
      italic: kind === 'signature',
      bold: kind === 'stamp',
      filled: presetText.length > 0,
      strokeWidth,
    };
    pushHistory(pages, [...objects, newObj]);
    setSelectedId(newObj.id);
    if (kind === 'text' || kind === 'field' || kind === 'note') {
      setEditingTextId(newObj.id);
    }
    setActiveTool('select');
  };

  const addObjectOnCurrentPage = (kind: DocObject['kind'], presetText = '') => {
    const targetPage = pages[currentPageIdx] || pages[0];
    if (!targetPage) return;
    placeObjectAt(targetPage.id, 14 + ((objects.length * 4) % 24), 20 + ((objects.length * 6) % 45), kind, presetText);
    setGridView(false);
  };

  const handlePageAction = (pageId: string, action: 'up' | 'down' | 'rotate' | 'rotateLeft' | 'duplicate' | 'delete') => {
    const idx = pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    if (action === 'up' && idx > 0) {
      const next = [...pages];
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      pushHistory(next, objects);
      setCurrentPageIdx(idx - 1);
    } else if (action === 'down' && idx < pages.length - 1) {
      const next = [...pages];
      [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
      pushHistory(next, objects);
      setCurrentPageIdx(idx + 1);
    } else if (action === 'rotate') {
      const next = pages.map((p) => (p.id === pageId ? { ...p, rotation: (p.rotation + 90) % 360 } : p));
      pushHistory(next, objects);
    } else if (action === 'rotateLeft') {
      const next = pages.map((p) => (p.id === pageId ? { ...p, rotation: (p.rotation + 270) % 360 } : p));
      pushHistory(next, objects);
    } else if (action === 'duplicate') {
      const src = pages[idx];
      const copyId = `p-${Date.now()}`;
      const copy: DocPage = { ...src, id: copyId, label: `${pages.length + 1}` };
      const nextPages = [...pages.slice(0, idx + 1), copy, ...pages.slice(idx + 1)];
      const copiedObjs = objects
        .filter((o) => o.pageId === src.id)
        .map((o, i) => ({ ...o, id: `${o.id}-cp-${Date.now()}-${i}`, pageId: copyId }));
      pushHistory(nextPages, [...objects, ...copiedObjs]);
    } else if (action === 'delete' && pages.length > 1) {
      const nextPages = pages.filter((p) => p.id !== pageId);
      const nextObjs = objects.filter((o) => o.pageId !== pageId);
      pushHistory(nextPages, nextObjs);
      setCurrentPageIdx(Math.max(0, idx - 1));
    }
  };

  const handleAddBlankPage = () => {
    const newId = `p-${Date.now()}`;
    const nextPages: DocPage[] = [
      ...pages,
      {
        id: newId,
        label: `${pages.length + 1}`,
        rotation: 0,
        heading: `NEW PAGE ${pages.length + 1}`,
        sectionTag: 'Blank Sheet',
        outlineTitle: `${pages.length + 1}. Custom Document Page`,
      },
    ];
    pushHistory(nextPages, objects);
    setCurrentPageIdx(nextPages.length - 1);
  };

  const handleBulkGridAction = (action: 'rotateLeft' | 'rotateRight' | 'delete' | 'extract') => {
    if (selectedGridPages.length === 0) return;
    if (action === 'rotateLeft') {
      pushHistory(
        pages.map((p) => (selectedGridPages.includes(p.id) ? { ...p, rotation: (p.rotation + 270) % 360 } : p)),
        objects
      );
    } else if (action === 'rotateRight') {
      pushHistory(
        pages.map((p) => (selectedGridPages.includes(p.id) ? { ...p, rotation: (p.rotation + 90) % 360 } : p)),
        objects
      );
    } else if (action === 'delete') {
      const remaining = pages.filter((p) => !selectedGridPages.includes(p.id));
      if (remaining.length > 0) {
        pushHistory(remaining, objects.filter((o) => !selectedGridPages.includes(o.pageId)));
        setSelectedGridPages([]);
      }
    } else if (action === 'extract') {
      const extracted = pages.filter((p) => selectedGridPages.includes(p.id));
      if (extracted.length > 0) {
        pushHistory(extracted, objects.filter((o) => selectedGridPages.includes(o.pageId)));
        setSelectedGridPages([]);
        setGridView(false);
      }
    }
  };

  const handleFilterOddEven = (keep: 'odd' | 'even') => {
    if (pages.length < 2) return;
    const filtered = pages.filter((_, idx) => (keep === 'odd' ? idx % 2 === 0 : idx % 2 === 1));
    if (filtered.length === 0) return;
    const keepIds = new Set(filtered.map((p) => p.id));
    pushHistory(filtered, objects.filter((o) => keepIds.has(o.pageId)));
    setCurrentPageIdx(0);
    setSelectedGridPages([]);
    showToast(`Kept ${filtered.length} ${keep} page(s)`);
  };

  // Image -> PDF: Normalize any image format via canvas so 100% of images convert cleanly offline
  const handleImagesToPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const newPages: DocPage[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const rawUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!rawUrl) continue;

      const normalizedUrl = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || 740;
          const h = img.naturalHeight || 980;
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.92));
          } else {
            resolve(rawUrl);
          }
        };
        img.onerror = () => resolve(rawUrl);
        img.src = rawUrl;
      });

      newPages.push({
        id: `imgpage-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        label: `${pages.length + i + 1}`,
        rotation: 0,
        heading: file.name,
        sectionTag: 'Image Page',
        outlineTitle: file.name,
        bgImageUrl: normalizedUrl,
      });
    }
    if (newPages.length > 0) {
      if (pages.length === 0) {
        setUploadedPdfBytes(null);
        setDocTitle('Images-Converted.pdf');
        pushHistory(newPages, []);
        setCurrentPageIdx(0);
      } else {
        const combined = [...pages, ...newPages];
        pushHistory(combined, objects);
        setCurrentPageIdx(pages.length);
      }
      setSelectedId(null);
      showToast(`Converted ${newPages.length} image(s) into PDF pages — click Export to download`);
    }
    e.target.value = '';
  };

  // Load Local Saved Docs from browser localStorage (100% offline) & sync theme
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('dark'));
    try {
      const raw = localStorage.getItem(LOCAL_SAVED_DOCS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setLocalDocs(parsed);
      }
    } catch {}
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {}
  };

  const buildDocSnapshotJson = () =>
    JSON.stringify({
      title: docTitle,
      pages: pages.map(({ sourcePdfId: _s, sourcePageIndex: _i, ...rest }) => rest),
      objects,
      watermarkText,
      pageNumFormat,
      scrubMetadata,
      savedAt: new Date().toISOString(),
    });

  const handleSaveLocal = () => {
    if (pages.length === 0) {
      showToast('Add or open a page before saving');
      return;
    }
    try {
      const id = currentLocalDocId || `local-${Date.now()}`;
      const entry: SavedDocEntry = {
        id,
        title: docTitle,
        updatedAt: new Date().toISOString(),
        pageCount: pages.length,
        dataJson: buildDocSnapshotJson(),
      };
      const next = [entry, ...localDocs.filter((d) => d.id !== id)].slice(0, 25);
      localStorage.setItem(LOCAL_SAVED_DOCS_KEY, JSON.stringify(next));
      setLocalDocs(next);
      setCurrentLocalDocId(id);
      setSaveLabel('Saved on local PC');
      showToast(`Saved "${docTitle}" locally in browser`);
    } catch {
      showToast('Browser storage full — use "Save File to PC" instead');
    }
  };

  const handleDownloadProjectFile = () => {
    if (pages.length === 0) {
      showToast('Add or open a page before saving');
      return;
    }
    const blob = new Blob([buildDocSnapshotJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${docTitle.replace(/\.pdf$/i, '')}.adins-pdf.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaveLabel('Saved file to PC');
    showToast('Saved editable project file to your PC');
  };

  const handleImportProjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      handleLoadSavedDoc({
        id: `file-${Date.now()}`,
        title: file.name.replace(/\.adins-pdf\.json$/i, '.pdf'),
        updatedAt: new Date().toISOString(),
        pageCount: 0,
        dataJson: text,
      });
    } catch {
      showToast('Could not read project file');
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadSavedDoc = (entry: SavedDocEntry) => {
    try {
      const parsed = JSON.parse(entry.dataJson || '{}');
      const loadedPages: DocPage[] = Array.isArray(parsed.pages) ? parsed.pages : [];
      const loadedObjects: DocObject[] = Array.isArray(parsed.objects) ? parsed.objects : [];
      setUploadedPdfBytes(null);
      pdfSourcesRef.current = {};
      setDocTitle(parsed.title || entry.title || 'Untitled Document.pdf');
      setPages(loadedPages);
      setObjects(loadedObjects);
      setWatermarkText(typeof parsed.watermarkText === 'string' ? parsed.watermarkText : '');
      setPageNumFormat(parsed.pageNumFormat || 'Page 1 of N');
      setScrubMetadata(parsed.scrubMetadata !== undefined ? Boolean(parsed.scrubMetadata) : true);
      setHistory([]);
      setFuture([]);
      setCurrentPageIdx(0);
      setSelectedId(null);
      setGridView(false);
      setCurrentLocalDocId(entry.id);
      setSavedModalOpen(false);
      setSaveLabel('Loaded from local PC');
      showToast(`Opened "${parsed.title || entry.title}" (${loadedPages.length} pages)`);
    } catch {
      showToast('Could not read saved document data');
    }
  };

  const handleDeleteSavedDoc = (entry: SavedDocEntry) => {
    const next = localDocs.filter((d) => d.id !== entry.id);
    setLocalDocs(next);
    try {
      localStorage.setItem(LOCAL_SAVED_DOCS_KEY, JSON.stringify(next));
    } catch {}
    showToast('Deleted local saved document');
  };

  // Open or Merge & Rasterize real PDF
  const handleImportPdf = async (e: React.ChangeEvent<HTMLInputElement>, appendMode = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingPdf(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdfDoc = await PDFDocument.load(bytes);
      const count = pdfDoc.getPageCount();
      const sourcePdfId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      pdfSourcesRef.current[sourcePdfId] = bytes;

      if (!appendMode) {
        setUploadedPdfBytes(bytes);
        setDocTitle(file.name);
        setCurrentLocalDocId(undefined);
      }

      const pageImages: Array<string | undefined> = new Array(count).fill(undefined);
      let rasterFailed = false;
      try {
        const pdfjs = loadPdfJsLib();
        const loadingTask = pdfjs.getDocument({
          data: bytes.slice(),
          isEvalSupported: false,
          useSystemFonts: true,
        });
        const pdf = await loadingTask.promise;
        for (let i = 1; i <= count; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport }).promise;
            pageImages[i - 1] = canvas.toDataURL('image/jpeg', 0.88);
          }
        }
      } catch (renderErr) {
        rasterFailed = true;
        console.warn('PDF rasterization fallback:', renderErr);
      }

      const startIdx = appendMode ? pages.length : 0;
      const importedPages: DocPage[] = Array.from({ length: count }).map((_, i) => ({
        id: `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        label: `${startIdx + i + 1}`,
        rotation: pdfDoc.getPage(i).getRotation().angle,
        heading: `${file.name} — Page ${i + 1}`,
        sectionTag: 'Imported PDF',
        outlineTitle: `${file.name} • Page ${i + 1}`,
        bgImageUrl: pageImages[i],
        sourcePdfId,
        sourcePageIndex: i,
      }));

      if (appendMode) {
        const merged = [...pages, ...importedPages];
        pushHistory(merged, objects);
        setCurrentPageIdx(pages.length);
        setSaveLabel(`Merged +${count} pages`);
        showToast(
          rasterFailed
            ? `Merged ${count} pages (preview rasterizer offline)`
            : `Merged ${file.name} (+${count} pages)`
        );
      } else {
        setPages(importedPages);
        setObjects([]);
        setHistory([]);
        setFuture([]);
        setCurrentPageIdx(0);
        setSelectedId(null);
        setSaveLabel(`Loaded ${count} PDF pages`);
        showToast(
          rasterFailed
            ? `Opened ${file.name} (${count} pages — preview rasterizer offline)`
            : `Opened ${file.name} (${count} pages)`
        );
      }
    } catch {
      showToast('Could not parse PDF file. Please choose a valid unencrypted PDF.');
    } finally {
      setLoadingPdf(false);
      e.target.value = '';
    }
  };

  // Export / Compress / Extract Range PDF (100% offline via pdf-lib)
  const buildAndDownloadPdf = async (compressMode = false, customPages?: DocPage[]) => {
    const targetPages = customPages ?? pages;
    if (targetPages.length === 0) {
      showToast('Nothing to export — add a page or open a PDF first');
      return;
    }
    setExporting(true);
    try {
      const pdfDoc = await PDFDocument.create();
      const loadedSources: Record<string, PDFDocument> = {};
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

      if (scrubMetadata) {
        pdfDoc.setTitle('');
        pdfDoc.setAuthor('');
        pdfDoc.setSubject('');
        pdfDoc.setKeywords([]);
        pdfDoc.setProducer('Adins PDF Workspace');
        pdfDoc.setCreator('');
      }

      for (let idx = 0; idx < targetPages.length; idx++) {
        const p = targetPages[idx];
        let pdfPage;
        const srcBytes = p.sourcePdfId ? pdfSourcesRef.current[p.sourcePdfId] : undefined;

        if (!compressMode && srcBytes && p.sourcePageIndex !== undefined) {
          if (!loadedSources[p.sourcePdfId!]) {
            loadedSources[p.sourcePdfId!] = await PDFDocument.load(srcBytes);
          }
          const [copied] = await pdfDoc.copyPages(loadedSources[p.sourcePdfId!], [p.sourcePageIndex]);
          pdfPage = pdfDoc.addPage(copied);
        } else {
          pdfPage = pdfDoc.addPage([595, 842]);
        }

        const { width, height } = pdfPage.getSize();
        if (p.rotation) pdfPage.setRotation(degrees(p.rotation));

        // Draw page background image (for Image-to-PDF, Saved Docs without raw bytes, or Compressed re-encoded pages)
        if (p.bgImageUrl && (compressMode || !srcBytes)) {
          try {
            let imgDataUrl = p.bgImageUrl;
            if (compressMode) {
              // Downscale/re-encode to JPEG 0.65 for real size compression
              const imgEl = new Image();
              imgEl.src = p.bgImageUrl;
              await new Promise((res) => { imgEl.onload = res; imgEl.onerror = res; });
              const c = document.createElement('canvas');
              c.width = Math.min(1200, imgEl.naturalWidth || 740);
              c.height = Math.round(c.width * ((imgEl.naturalHeight || 980) / (imgEl.naturalWidth || 740)));
              const cx = c.getContext('2d');
              if (cx) {
                cx.fillStyle = '#ffffff';
                cx.fillRect(0, 0, c.width, c.height);
                cx.drawImage(imgEl, 0, 0, c.width, c.height);
                imgDataUrl = c.toDataURL('image/jpeg', compressQuality);
              }
            }
            const imgBytes = await fetch(imgDataUrl).then((r) => r.arrayBuffer());
            const embeddedBg = imgDataUrl.includes('image/png')
              ? await pdfDoc.embedPng(imgBytes)
              : await pdfDoc.embedJpg(imgBytes).catch(() => pdfDoc.embedPng(imgBytes));
            const imgW = embeddedBg.width || width;
            const imgH = embeddedBg.height || height;
            const fitScale = Math.min(width / imgW, height / imgH);
            const drawW = imgW * fitScale;
            const drawH = imgH * fitScale;
            pdfPage.drawImage(embeddedBg, {
              x: (width - drawW) / 2,
              y: (height - drawH) / 2,
              width: drawW,
              height: drawH,
            });
          } catch {}
        }

        const pageObjs = objects.filter((o) => o.pageId === p.id);
        for (const obj of pageObjs) {
          const xPt = (obj.x / 100) * width;
          const yPt = height - (obj.y / 100) * height - 16;
          const [r, g, b] = hexToRgbTuple(obj.color);

          if (obj.kind === 'highlight') {
            pdfPage.drawRectangle({
              x: xPt,
              y: yPt,
              width: (obj.w / 100) * width,
              height: 18,
              color: rgb(r, g, b),
              opacity: Math.max(0.15, obj.opacity / 100),
            });
          } else if (obj.kind === 'redact') {
            pdfPage.drawRectangle({
              x: xPt,
              y: Math.max(12, yPt - 4),
              width: Math.max(30, (obj.w / 100) * width),
              height: Math.max(18, (obj.h / 100) * height),
              color: rgb(0, 0, 0),
              opacity: 1,
            });
          } else if (obj.kind === 'rect') {
            pdfPage.drawRectangle({
              x: xPt,
              y: Math.max(20, yPt - 36),
              width: Math.max(30, (obj.w / 100) * width),
              height: 48,
              borderColor: rgb(r, g, b),
              borderWidth: obj.strokeWidth || 2,
            });
          } else if ((obj.kind === 'image' || obj.kind === 'signature') && obj.imageUrl) {
            try {
              const imgBytes = await fetch(obj.imageUrl).then((res) => res.arrayBuffer());
              const embedded = obj.imageUrl.includes('image/png') || obj.imageUrl.startsWith('data:image/png')
                ? await pdfDoc.embedPng(imgBytes)
                : await pdfDoc.embedJpg(imgBytes).catch(() => pdfDoc.embedPng(imgBytes));
              pdfPage.drawImage(embedded, {
                x: xPt,
                y: Math.max(24, yPt - 36),
                width: Math.max(60, (obj.w / 100) * width),
                height: Math.max(36, (obj.h / 100) * height),
              });
            } catch {}
          } else if (obj.text.trim()) {
            pdfPage.drawText(obj.text.slice(0, 300), {
              x: xPt,
              y: Math.max(32, yPt),
              size: Math.min(22, Math.max(9, obj.fontSize * 0.8)),
              font: obj.bold ? boldFont : font,
              color: rgb(r, g, b),
              maxWidth: Math.max(100, (obj.w / 100) * width),
            });
          }
        }

        if (watermarkText.trim()) {
          pdfPage.drawText(watermarkText.trim(), {
            x: width * 0.22,
            y: height * 0.5,
            size: 42,
            font: boldFont,
            color: rgb(0.58, 0.64, 0.72),
            opacity: 0.22,
            rotate: degrees(35),
          });
        }

        const pageNumStr = formatPageNumberLabel(pageNumFormat, idx, targetPages.length);
        if (pageNumStr) {
          pdfPage.drawText(pageNumStr, {
            x: width - 96,
            y: 20,
            size: 9,
            font,
            color: rgb(0.45, 0.5, 0.58),
          });
        }

        if (footerText.trim()) {
          pdfPage.drawText(footerText.trim().slice(0, 80), {
            x: 36,
            y: 20,
            size: 9,
            font,
            color: rgb(0.45, 0.5, 0.58),
          });
        }
      }

      const outBytes = await pdfDoc.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const baseName = docTitle.replace(/\.pdf$/i, '');
      a.href = url;
      a.download = customPages
        ? `${baseName}-extracted.pdf`
        : compressMode
          ? `${baseName}-compressed.pdf`
          : `${baseName}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      const kb = (outBytes.byteLength / 1024).toFixed(1);
      if (compressMode && uploadedPdfBytes) {
        const origKb = (uploadedPdfBytes.byteLength / 1024).toFixed(1);
        showToast(`Compressed PDF: ${origKb} KB → ${kb} KB`);
      } else {
        showToast(`Exported ${a.download} (${kb} KB)`);
      }
    } finally {
      setExporting(false);
    }
  };

  const handleApplySignature = () => {
    const targetPage = pages[currentPageIdx] || pages[0];
    if (!targetPage) return;

    if (sigTab === 'draw' && sigCanvasRef.current) {
      const dataUrl = sigCanvasRef.current.toDataURL('image/png');
      const sigObj: DocObject = {
        id: `sig-${Date.now()}`,
        pageId: targetPage.id,
        kind: 'signature',
        x: 20,
        y: 68,
        w: 28,
        h: 9,
        text: 'Signed',
        imageUrl: dataUrl,
        fontFamily: 'Georgia',
        fontSize: 16,
        color: '#0F172A',
        opacity: 100,
        filled: true,
      };
      pushHistory(pages, [...objects, sigObj]);
      setSelectedId(sigObj.id);
    } else {
      addObjectOnCurrentPage('signature', sigTyped.trim() || 'Isuru Sameera');
    }
    setSigModalOpen(false);
  };

  const filteredAnnotations = useMemo(() => {
    const list = objects.filter((o) =>
      ['highlight', 'note', 'rect', 'circle', 'redact', 'stamp', 'signature', 'field', 'pen'].includes(o.kind)
    );
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter((o) => o.text.toLowerCase().includes(q) || (o.placeholder || '').toLowerCase().includes(q));
  }, [objects, searchQuery]);

  return (
    <div
      className="fixed inset-0 z-[90] w-full h-[100dvh] overflow-hidden flex flex-col select-none text-[#0F172A] bg-[#F3F5F8]"
      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
    >
      <input ref={fileInputRef} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => handleImportPdf(e, false)} />
      <input ref={mergePdfInputRef} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => handleImportPdf(e, true)} />
      <input ref={imagesToPdfInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleImagesToPdf} />
      <input ref={projectFileInputRef} type="file" accept=".json,.adins-pdf.json,application/json" className="hidden" onChange={handleImportProjectFile} />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            const targetPage = pages[currentPageIdx] || pages[0];
            if (targetPage && typeof reader.result === 'string') {
              const imgObj: DocObject = {
                id: `img-${Date.now()}`,
                pageId: targetPage.id,
                kind: 'image',
                x: 20,
                y: 30,
                w: 32,
                h: 20,
                text: f.name,
                imageUrl: reader.result,
                fontFamily: 'Inter',
                fontSize: 12,
                color: '#0F172A',
                opacity: 100,
              };
              pushHistory(pages, [...objects, imgObj]);
              setSelectedId(imgObj.id);
            }
          };
          reader.readAsDataURL(f);
          e.target.value = '';
        }}
      />

      {/* Local Saved Documents Modal (100% Offline, Local PC Only) */}
      {savedModalOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Local Saved Documents (100% Offline)</h3>
                <p className="text-[11px] text-[#64748B]">
                  Saved only on your local PC &amp; browser — nothing is uploaded to any cloud server.
                </p>
              </div>
              <button type="button" onClick={() => setSavedModalOpen(false)} className="text-[#94A3B8] hover:text-[#0F172A] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-[65vh] overflow-y-auto space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {pages.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleSaveLocal}
                      className="px-3 py-1.5 rounded-lg bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Draft in Browser
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadProjectFile}
                      className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Save Project File to PC
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => projectFileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#CBD5E1] text-[#0F172A] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#2563EB]" /> Open Project File from PC
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                    <HardDrive className="w-3.5 h-3.5 text-[#10B981]" /> Browser Drafts ({localDocs.length})
                  </span>
                </div>
                {localDocs.length === 0 ? (
                  <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] text-xs text-[#94A3B8]">
                    No locally saved browser drafts yet. Use &ldquo;Save Local&rdquo; or &ldquo;Save Project File to PC&rdquo; to keep your work offline.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {localDocs.map((doc) => (
                      <div key={doc.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F172A] truncate">{doc.title}</div>
                          <div className="text-[11px] text-[#64748B]">
                            {doc.pageCount} page(s) • {new Date(doc.updatedAt).toLocaleString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLoadSavedDoc(doc)}
                            className="px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Open &amp; Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedDoc(doc)}
                            title="Delete"
                            className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Signature Pad Modal */}
      {sigModalOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E7EB] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <FileSignature className="w-4 h-4 text-[#2563EB]" /> Create Signature
              </h3>
              <button type="button" onClick={() => setSigModalOpen(false)} className="text-[#94A3B8] hover:text-[#0F172A] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex bg-[#F8FAFC] p-1 rounded-xl border border-[#E5E7EB]">
              <button
                type="button"
                onClick={() => setSigTab('draw')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  sigTab === 'draw' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
                }`}
              >
                Draw Signature
              </button>
              <button
                type="button"
                onClick={() => setSigTab('type')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  sigTab === 'type' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B]'
                }`}
              >
                Type Signature
              </button>
            </div>

            {sigTab === 'draw' ? (
              <div className="space-y-2">
                <canvas
                  ref={sigCanvasRef}
                  width={390}
                  height={150}
                  onMouseDown={(e) => {
                    const ctx = sigCanvasRef.current?.getContext('2d');
                    if (!ctx || !sigCanvasRef.current) return;
                    const rect = sigCanvasRef.current.getBoundingClientRect();
                    sigDrawingRef.current = true;
                    ctx.strokeStyle = '#0F172A';
                    ctx.lineWidth = 2.4;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
                  }}
                  onMouseMove={(e) => {
                    if (!sigDrawingRef.current || !sigCanvasRef.current) return;
                    const ctx = sigCanvasRef.current.getContext('2d');
                    if (!ctx) return;
                    const rect = sigCanvasRef.current.getBoundingClientRect();
                    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
                    ctx.stroke();
                  }}
                  onMouseUp={() => { sigDrawingRef.current = false; }}
                  onMouseLeave={() => { sigDrawingRef.current = false; }}
                  className="w-full h-[150px] bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl cursor-crosshair"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const c = sigCanvasRef.current;
                      c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                    }}
                    className="text-xs font-semibold text-[#64748B] hover:text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5" /> Clear
                  </button>
                </div>
              </div>
            ) : (
              <input
                type="text"
                value={sigTyped}
                onChange={(e) => setSigTyped(e.target.value)}
                style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic' }}
                className="w-full px-4 py-4 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-2xl text-center text-[#0F172A] outline-none focus:border-[#2563EB]"
              />
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSigModalOpen(false)} className="px-4 py-2 rounded-xl border border-[#CBD5E1] text-xs font-semibold text-[#475569] cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={handleApplySignature} className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                Place Signature
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ZONE A: Top Application & Mode Bar (52px) */}
      <header className="h-[52px] shrink-0 bg-white dark:bg-[#111827] border-b border-[#E5E7EB] dark:border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-3 z-30 text-[#0F172A] dark:text-slate-100">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/tools"
            title="Back to Tools Suite"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] hover:bg-[#EFF6FF] hover:border-[#2563EB]/40 hover:text-[#2563EB] text-[#0F172A] text-[12px] font-semibold transition-colors shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Tools</span>
            <span className="sm:hidden">Tools</span>
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {editingTitle ? (
                <input
                  autoFocus
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  onBlur={() => setEditingTitle(false)}
                  onKeyDown={(e) => e.key === 'Enter' && setEditingTitle(false)}
                  className="text-[14px] font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#2563EB] rounded px-1.5 py-0.5 outline-none w-52"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  className="group flex items-center gap-1 text-[14px] font-semibold text-[#0F172A] truncate hover:text-[#2563EB] cursor-pointer"
                >
                  <span className="truncate max-w-[190px]">{docTitle}</span>
                  <Pencil className="w-3 h-3 text-[#94A3B8] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </button>
              )}
            </div>
            <div className="text-[11px] text-[#94A3B8] leading-tight truncate">
              {loadingPdf ? 'Rendering PDF pages...' : saveLabel}
            </div>
          </div>
        </div>

        {/* Center Mode Switcher */}
        <nav className="hidden lg:flex items-center gap-1 bg-[#F8FAFC] p-1 rounded-xl border border-[#E5E7EB]">
          {(
            [
              { id: 'edit', label: 'Edit' },
              { id: 'annotate', label: 'Annotate' },
              { id: 'fill', label: 'Fill & Sign' },
              { id: 'organize', label: 'Organize' },
              { id: 'convert', label: 'Export & Tools' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeSwitch(item.id)}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#EFF6FF] text-[#2563EB] shadow-2xs ring-1 ring-[#2563EB]/20'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Cluster */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="p-1.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 hover:bg-white dark:hover:bg-slate-700 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[#475569]" />}
          </button>
          <button
            type="button"
            onClick={() => setSavedModalOpen(true)}
            title="View & Open Local Saved Documents"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] hover:bg-white text-[12px] font-semibold text-[#0F172A] cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#2563EB]" />
            <span className="hidden lg:inline">Saved</span>
            {localDocs.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#EFF6FF] text-[#2563EB] text-[10px] font-bold tabular-nums">
                {localDocs.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleSaveLocal}
            title="Save locally in browser (offline, no upload)"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-[12px] font-semibold text-[#0F172A] cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-[#10B981]" />
            <span className="hidden xl:inline">Save Local</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] text-[12px] font-semibold text-[#0F172A] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Open PDF
          </button>

          <button
            type="button"
            onClick={() => buildAndDownloadPdf(false)}
            disabled={exporting || pages.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-[12px] font-semibold shadow-sm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export'}
          </button>
        </div>
      </header>

      {/* ZONE B: Contextual Sub-Toolbar (44px) */}
      <div className="h-[44px] shrink-0 bg-[#F8FAFC] dark:bg-[#0F1623] border-b border-[#E5E7EB] dark:border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar z-20">
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={handleUndo} disabled={history.length === 0} title="Undo (Ctrl+Z)" className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 text-[#475569] hover:text-[#0F172A] cursor-pointer">
            <Undo2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={handleRedo} disabled={future.length === 0} title="Redo (Ctrl+Y)" className="p-1.5 rounded-lg hover:bg-white disabled:opacity-35 text-[#475569] hover:text-[#0F172A] cursor-pointer">
            <Redo2 className="w-4 h-4" />
          </button>
          <div className="w-px h-5 bg-[#E5E7EB] mx-1.5" />

          {mode === 'edit' && (
            <>
              {[
                { id: 'select' as SubTool, label: 'Select', icon: MousePointer2, onClick: () => setActiveTool('select') },
                { id: 'edit_text' as SubTool, label: 'Edit Text', icon: Type, onClick: () => setActiveTool('edit_text') },
                { id: 'add_text' as SubTool, label: 'Add Text', icon: Plus, onClick: () => { setActiveTool('add_text'); showToast('Click anywhere on the page to place text'); } },
                { id: 'add_image' as SubTool, label: 'Add Image', icon: ImagePlus, onClick: () => imageInputRef.current?.click() },
                { id: 'watermark' as SubTool, label: 'Watermark', icon: Stamp, onClick: () => setWatermarkText((w) => (w ? '' : 'CONFIDENTIAL')) },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTool === t.id || (t.id === 'watermark' && Boolean(watermarkText));
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={t.onClick}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                      active ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold' : 'text-[#475569] hover:bg-white hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}

              {selectedObj && (
                <>
                  <div className="w-px h-5 bg-[#E5E7EB] mx-1.5" />
                  <select
                    value={selectedObj.fontFamily}
                    onChange={(e) => updateObject(selectedObj.id, { fontFamily: e.target.value })}
                    className="h-7 px-2 rounded-md bg-white border border-[#CBD5E1] text-[12px] text-[#0F172A] outline-none"
                  >
                    <option value="Inter">Inter</option>
                    <option value="Georgia">Georgia</option>
                    <option value="JetBrains Mono">Mono</option>
                  </select>
                  <div className="flex items-center bg-white border border-[#CBD5E1] rounded-md h-7 px-1 gap-1 tabular-nums text-[12px]">
                    <button type="button" onClick={() => updateObject(selectedObj.id, { fontSize: Math.max(9, selectedObj.fontSize - 1) })} className="px-1 text-[#475569] hover:text-[#0F172A] cursor-pointer">-</button>
                    <span className="w-5 text-center font-medium">{selectedObj.fontSize}</span>
                    <button type="button" onClick={() => updateObject(selectedObj.id, { fontSize: Math.min(36, selectedObj.fontSize + 1) })} className="px-1 text-[#475569] hover:text-[#0F172A] cursor-pointer">+</button>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSpectrumHex(selectedObj.color); setShowColorPopover((v) => !v); }}
                    title="Color & Properties"
                    className="h-7 px-2 rounded-md bg-white border border-[#CBD5E1] flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
                  >
                    <span className="w-3.5 h-3.5 rounded-full border border-[#CBD5E1]" style={{ backgroundColor: selectedObj.color }} />
                    <span className="tabular-nums">{selectedObj.opacity}%</span>
                  </button>
                  <button type="button" onClick={() => updateObject(selectedObj.id, { bold: !selectedObj.bold })} className={`p-1.5 rounded-md cursor-pointer ${selectedObj.bold ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-white'}`}><Bold className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => updateObject(selectedObj.id, { italic: !selectedObj.italic })} className={`p-1.5 rounded-md cursor-pointer ${selectedObj.italic ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-white'}`}><Italic className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => updateObject(selectedObj.id, { underline: !selectedObj.underline })} className={`p-1.5 rounded-md cursor-pointer ${selectedObj.underline ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-white'}`}><Underline className="w-3.5 h-3.5" /></button>
                  <button type="button" onClick={() => updateObject(selectedObj.id, { strike: !selectedObj.strike })} className={`p-1.5 rounded-md cursor-pointer ${selectedObj.strike ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-white'}`}><Strikethrough className="w-3.5 h-3.5" /></button>
                  <button
                    type="button"
                    onClick={() => updateObject(selectedObj.id, { align: selectedObj.align === 'center' ? 'right' : selectedObj.align === 'right' ? 'left' : 'center' })}
                    className="p-1.5 rounded-md text-[#475569] hover:bg-white cursor-pointer"
                  >
                    {selectedObj.align === 'center' ? <AlignCenter className="w-3.5 h-3.5" /> : selectedObj.align === 'right' ? <AlignRight className="w-3.5 h-3.5" /> : <AlignLeft className="w-3.5 h-3.5" />}
                  </button>
                  <button type="button" onClick={() => deleteObject(selectedObj.id)} className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </>
              )}
            </>
          )}

          {mode === 'annotate' && (
            <>
              {[
                { id: 'highlight' as SubTool, label: 'Highlight', icon: Highlighter, tip: 'Click on page to place highlight' },
                { id: 'underline' as SubTool, label: 'Underline', icon: Underline, tip: 'Click on page to underline' },
                { id: 'pen' as SubTool, label: 'Pen', icon: PenTool, tip: 'Drag directly on page to draw freehand' },
                { id: 'note' as SubTool, label: 'Callout Note', icon: StickyNote, tip: 'Click on page to drop sticky note' },
                { id: 'rect' as SubTool, label: 'Rectangle', icon: Square, tip: 'Click on page to place rectangle' },
                { id: 'circle' as SubTool, label: 'Circle', icon: Circle, tip: 'Click on page to place circle' },
                { id: 'redact' as SubTool, label: 'Redact', icon: EyeOff, tip: 'Click on page to place black redaction box' },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { setActiveTool(t.id); showToast(t.tip); }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium cursor-pointer ${
                      activeTool === t.id ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold' : 'text-[#475569] hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
              <div className="flex items-center gap-1 ml-1 bg-white border border-[#CBD5E1] rounded-lg px-2 py-0.5 text-[11px]">
                <span className="text-[#64748B]">Stroke</span>
                <input type="range" min={1} max={8} step={0.5} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-16 accent-[#2563EB]" />
              </div>
              <button
                type="button"
                onClick={() => setShowColorPopover((v) => !v)}
                className="ml-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium cursor-pointer"
              >
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: spectrumHex }} />
                Color
              </button>
            </>
          )}

          {mode === 'fill' && (
            <>
              <button type="button" onClick={() => setSigModalOpen(true)} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#2563EB] font-semibold text-[12px] cursor-pointer">
                <FileSignature className="w-3.5 h-3.5" /> Sign
              </button>
              {[
                { id: 'initials' as SubTool, label: 'Initials', icon: PenTool, kind: 'signature' as DocObject['kind'], text: 'I.S.' },
                { id: 'textbox' as SubTool, label: 'Text Box', icon: Type, kind: 'field' as DocObject['kind'], text: '' },
                { id: 'check' as SubTool, label: 'Checkmark', icon: Check, kind: 'stamp' as DocObject['kind'], text: '✓' },
                { id: 'cross' as SubTool, label: 'Cross', icon: X, kind: 'stamp' as DocObject['kind'], text: '✕' },
                { id: 'date' as SubTool, label: 'Date Stamp', icon: Calendar, kind: 'field' as DocObject['kind'], text: new Date().toLocaleDateString('en-US') },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { setActiveTool(t.id); addObjectOnCurrentPage(t.kind, t.text); }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium cursor-pointer ${
                      activeTool === t.id ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold' : 'text-[#475569] hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
              <div className="ml-2 px-2.5 py-1 rounded-full bg-[#FEF3C7] border border-[#F59E0B]/30 text-[11px] font-semibold text-[#92400E] flex items-center gap-2">
                <span>{fillableFields.length} fields detected</span>
                <button type="button" onClick={() => setHighlightFields((v) => !v)} className="underline font-bold cursor-pointer">
                  {highlightFields ? 'Hide' : 'Highlight'}
                </button>
              </div>
            </>
          )}

          {mode === 'organize' && (
            <>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'rotateLeft')} disabled={pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <RotateCcw className="w-3.5 h-3.5" /> Left
              </button>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'rotate')} disabled={pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <RotateCw className="w-3.5 h-3.5" /> Right
              </button>
              <button type="button" onClick={handleRotateAllPages} disabled={pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <RotateCw className="w-3.5 h-3.5 text-[#2563EB]" /> Rotate All
              </button>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'up')} disabled={currentPageIdx === 0 || pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <ChevronUp className="w-3.5 h-3.5" /> Move Up
              </button>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'down')} disabled={currentPageIdx >= pages.length - 1} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <ChevronDown className="w-3.5 h-3.5" /> Move Down
              </button>
              <button type="button" onClick={handleAddBlankPage} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Blank
              </button>
              <button type="button" onClick={() => mergePdfInputRef.current?.click()} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer">
                <FileUp className="w-3.5 h-3.5 text-[#10B981]" /> Merge PDF
              </button>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'duplicate')} disabled={pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <Copy className="w-3.5 h-3.5" /> Duplicate
              </button>
              <button type="button" onClick={() => handlePageAction(pages[currentPageIdx]?.id, 'delete')} disabled={pages.length <= 1} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-rose-200 text-[12px] font-medium text-rose-600 cursor-pointer disabled:opacity-45">
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <button type="button" onClick={handleReversePages} disabled={pages.length < 2} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                <ArrowUpRight className="w-3.5 h-3.5" /> Reverse
              </button>
              <button type="button" onClick={() => handleFilterOddEven('odd')} disabled={pages.length < 2} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                Odd Only
              </button>
              <button type="button" onClick={() => handleFilterOddEven('even')} disabled={pages.length < 2} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#0F172A] cursor-pointer disabled:opacity-45">
                Even Only
              </button>
              <button type="button" onClick={() => setSelectedGridPages(selectedGridPages.length === pages.length ? [] : pages.map((p) => p.id))} disabled={pages.length === 0} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-[#CBD5E1] text-[12px] font-medium text-[#2563EB] cursor-pointer disabled:opacity-45">
                {selectedGridPages.length === pages.length && pages.length > 0 ? 'Unselect All' : 'Select All'}
              </button>
              <button type="button" onClick={() => imagesToPdfInputRef.current?.click()} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/30 text-[12px] font-semibold text-[#2563EB] cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" /> Images → PDF
              </button>
            </>
          )}

          {mode === 'convert' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => imagesToPdfInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#EFF6FF] text-[12px] font-semibold text-[#0F172A] cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#2563EB]" /> Images → PDF
              </button>

              <div className="flex items-center bg-white border border-[#CBD5E1] rounded-lg overflow-hidden">
                <select
                  value={compressQuality}
                  onChange={(e) => setCompressQuality(Number(e.target.value))}
                  title="Compression Quality"
                  className="bg-transparent px-1.5 py-1 text-[11px] font-medium text-[#475569] outline-none border-r border-[#E5E7EB]"
                >
                  <option value={0.85}>High (85%)</option>
                  <option value={0.65}>Balanced (65%)</option>
                  <option value={0.45}>Max (45%)</option>
                </select>
                <button
                  type="button"
                  onClick={() => buildAndDownloadPdf(true)}
                  disabled={exporting || pages.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 hover:bg-[#EFF6FF] text-[12px] font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
                >
                  <Minimize2 className="w-3.5 h-3.5 text-[#10B981]" /> Compress
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportCurrentPagePng}
                disabled={pages.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#EFF6FF] text-[12px] font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#2563EB]" /> Page PNG
              </button>

              <div className="flex items-center gap-1 bg-white border border-[#CBD5E1] rounded-lg px-2 py-0.5 text-[12px]">
                <Hash className="w-3.5 h-3.5 text-[#475569]" />
                <select
                  value={pageNumFormat}
                  onChange={(e) => setPageNumFormat(e.target.value as PageNumberFormat)}
                  className="bg-transparent outline-none text-[12px] font-medium text-[#0F172A]"
                >
                  <option value="Page 1 of N">Page 1 of N</option>
                  <option value="1 / N">1 / N</option>
                  <option value="1">1</option>
                  <option value="none">No Numbers</option>
                </select>
              </div>

              <div className="flex items-center bg-white border border-[#CBD5E1] rounded-lg overflow-hidden">
                <input
                  type="text"
                  value={pageRangeInput}
                  onChange={(e) => setPageRangeInput(e.target.value)}
                  placeholder="Range (e.g. 1-3,5)"
                  className="w-28 px-2 py-1 text-[11px] text-[#0F172A] outline-none border-r border-[#E5E7EB]"
                />
                <button
                  type="button"
                  onClick={handleExtractRange}
                  disabled={exporting || pages.length === 0}
                  className="inline-flex items-center gap-1 px-2 py-1 hover:bg-[#EFF6FF] text-[11px] font-semibold text-[#2563EB] cursor-pointer disabled:opacity-50 border-r border-[#E5E7EB]"
                >
                  <Scissors className="w-3 h-3" /> Extract
                </button>
                <button
                  type="button"
                  onClick={handleSplitAllPages}
                  disabled={exporting || pages.length < 2}
                  title="Download each page as a separate PDF"
                  className="px-2 py-1 hover:bg-[#EFF6FF] text-[11px] font-semibold text-[#475569] cursor-pointer disabled:opacity-50"
                >
                  Split All
                </button>
              </div>

              <input
                type="text"
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                placeholder="Footer text..."
                className="h-7 px-2.5 rounded-lg bg-white border border-[#CBD5E1] text-[12px] text-[#0F172A] outline-none w-32"
              />

              <button
                type="button"
                onClick={() => window.print()}
                disabled={pages.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] hover:bg-[#EFF6FF] text-[12px] font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
              >
                <FileOutput className="w-3.5 h-3.5 text-[#475569]" /> Print
              </button>

              <input
                type="text"
                list="watermark-presets"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="Watermark (e.g. DRAFT)"
                className="h-7 px-2.5 rounded-lg bg-white border border-[#CBD5E1] text-[12px] text-[#0F172A] outline-none w-40"
              />
              <datalist id="watermark-presets">
                <option value="CONFIDENTIAL" />
                <option value="DRAFT" />
                <option value="APPROVED" />
                <option value="COPY" />
                <option value="DO NOT DISTRIBUTE" />
              </datalist>

              <button
                type="button"
                onClick={() => { setActiveTool('redact'); showToast('Click on page to place black redaction box'); }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[12px] font-semibold cursor-pointer ${
                  activeTool === 'redact' ? 'bg-[#0F172A] text-white border-[#0F172A]' : 'bg-white border-[#CBD5E1] text-[#0F172A]'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" /> Redact
              </button>

              <button
                type="button"
                onClick={() => setScrubMetadata((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[12px] font-semibold cursor-pointer ${
                  scrubMetadata ? 'bg-[#EFF6FF] border-[#2563EB]/30 text-[#2563EB]' : 'bg-white border-[#CBD5E1] text-[#475569]'
                }`}
                title="Strip author & creator metadata on export"
              >
                <Lock className="w-3.5 h-3.5" /> {scrubMetadata ? 'Metadata Scrubbed' : 'Keep Metadata'}
              </button>

              <button
                type="button"
                onClick={() => buildAndDownloadPdf(false)}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#2563EB] text-white text-[12px] font-semibold cursor-pointer"
              >
                <FileOutput className="w-3.5 h-3.5" /> Export PDF
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => { setRailCollapsed(false); setTimeout(() => searchInputRef.current?.focus(), 40); }}
          className="hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#CBD5E1] text-[11px] font-medium text-[#64748B] shrink-0 cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Search tools or text</span>
          <kbd className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[10px] font-mono text-[#475569]">⌘K</kbd>
        </button>
      </div>

      {/* BODY: Zone C + Zone D */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <aside className={`hidden md:flex shrink-0 bg-white border-r border-[#E5E7EB] flex flex-col transition-all duration-200 z-10 ${railCollapsed ? 'w-[44px]' : 'w-[240px]'}`}>
          {railCollapsed ? (
            <div className="flex flex-col items-center py-3 gap-3">
              <button type="button" onClick={() => setRailCollapsed(false)} title="Expand Navigation Rail" className="p-1.5 rounded-lg hover:bg-[#F1F5F9] text-[#475569] cursor-pointer">
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="p-2.5 border-b border-[#E5E7EB] space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <div className="flex bg-[#F8FAFC] p-0.5 rounded-lg border border-[#E5E7EB] flex-1">
                    {(
                      [
                        { id: 'pages', label: `Pages (${pages.length})` },
                        { id: 'annotations', label: 'Notes' },
                        { id: 'outline', label: 'Outline' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setLeftTab(t.id)}
                        className={`flex-1 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          leftTab === t.id ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#64748B] hover:text-[#0F172A]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setRailCollapsed(true)} title="Collapse Rail" className="p-1.5 rounded-lg hover:bg-[#F1F5F9] text-[#64748B] cursor-pointer">
                    <PanelLeftClose className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search in document..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E5E7EB] text-[12px] text-[#0F172A] placeholder:text-[#94A3B8] outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto bg-[#F8FAFC] p-3 space-y-3">
                {leftTab === 'pages' && (
                  <>
                    {pages.map((p, idx) => {
                      const active = idx === currentPageIdx;
                      const pageFields = objects.filter((o) => o.pageId === p.id && (o.kind === 'field' || o.kind === 'signature'));
                      const pageFilled = pageFields.filter((f) => f.text.trim().length > 0 || Boolean(f.imageUrl)).length;
                      return (
                        <div key={p.id} className="flex flex-col items-center">
                          <div
                            onClick={() => scrollToPage(idx)}
                            className={`w-[140px] h-[184px] bg-white rounded-xl p-2 relative cursor-pointer transition-all overflow-hidden ${
                              active ? 'border-2 border-[#2563EB] shadow-md' : 'border border-[#E5E7EB] hover:border-[#CBD5E1]'
                            }`}
                          >
                            <span className={`absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums text-white ${active ? 'bg-[#2563EB]' : 'bg-[#94A3B8]'}`}>
                              {idx + 1}
                            </span>
                            {pageFields.length > 0 && (
                              <span className="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded bg-[#10B981] text-white text-[9px] font-bold tabular-nums">
                                {pageFilled}/{pageFields.length}
                              </span>
                            )}
                            {p.bgImageUrl ? (
                              <img src={p.bgImageUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-contain pointer-events-none" style={{ transform: `rotate(${p.rotation}deg)` }} />
                            ) : (
                              <div className="mt-6 space-y-1.5 pointer-events-none" style={{ transform: `rotate(${p.rotation}deg)` }}>
                                <div className="text-[8px] font-bold text-[#0F172A] truncate">{p.heading}</div>
                                <div className="h-1.5 w-full bg-[#E2E8F0] rounded" />
                                <div className="h-1.5 w-5/6 bg-[#E2E8F0] rounded" />
                                <div className="h-1.5 w-4/6 bg-[#E2E8F0] rounded" />
                                <div className="h-8 w-full bg-[#F8FAFC] border border-[#E5E7EB] rounded mt-2" />
                                <div className="h-1.5 w-3/4 bg-[#E2E8F0] rounded" />
                              </div>
                            )}
                          </div>

                          {active && (
                            <div className="mt-1.5 flex items-center gap-0.5 bg-white border border-[#E5E7EB] rounded-lg px-1.5 py-1 shadow-sm">
                              <button type="button" onClick={() => handlePageAction(p.id, 'up')} title="Move Up" className="p-1 rounded hover:bg-[#F1F5F9] text-[#475569] cursor-pointer"><ChevronUp className="w-3 h-3" /></button>
                              <button type="button" onClick={() => handlePageAction(p.id, 'down')} title="Move Down" className="p-1 rounded hover:bg-[#F1F5F9] text-[#475569] cursor-pointer"><ChevronDown className="w-3 h-3" /></button>
                              <button type="button" onClick={() => handlePageAction(p.id, 'rotate')} title="Rotate" className="p-1 rounded hover:bg-[#F1F5F9] text-[#475569] cursor-pointer"><RotateCw className="w-3 h-3" /></button>
                              <button type="button" onClick={() => handlePageAction(p.id, 'duplicate')} title="Duplicate" className="p-1 rounded hover:bg-[#F1F5F9] text-[#475569] cursor-pointer"><Copy className="w-3 h-3" /></button>
                              <button type="button" onClick={() => handlePageAction(p.id, 'delete')} title="Delete" className="p-1 rounded hover:bg-rose-50 text-rose-600 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div className="w-[140px] mx-auto space-y-1.5 pt-1">
                      <button
                        type="button"
                        onClick={handleAddBlankPage}
                        className="w-full py-2 rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#2563EB] hover:bg-[#EFF6FF] text-[11px] font-semibold text-[#475569] hover:text-[#2563EB] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" /> Blank Page
                      </button>
                      <button
                        type="button"
                        onClick={() => mergePdfInputRef.current?.click()}
                        className="w-full py-2 rounded-xl border border-dashed border-[#CBD5E1] hover:border-[#10B981] hover:bg-emerald-50 text-[11px] font-semibold text-[#475569] hover:text-[#10B981] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <FileUp className="w-3.5 h-3.5" /> Merge PDF
                      </button>
                    </div>
                  </>
                )}

                {leftTab === 'annotations' && (
                  <div className="space-y-2">
                    {filteredAnnotations.map((ann) => {
                      const pIdx = pages.findIndex((p) => p.id === ann.pageId);
                      return (
                        <button
                          key={ann.id}
                          type="button"
                          onClick={() => { setSelectedId(ann.id); if (pIdx >= 0) scrollToPage(pIdx); }}
                          className={`w-full text-left p-2.5 rounded-xl bg-white border transition-all cursor-pointer ${
                            selectedId === ann.id ? 'border-[#2563EB] ring-1 ring-[#2563EB]/20' : 'border-[#E5E7EB]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#64748B]">
                            <span>{ann.kind}</span>
                            <span>Page {pIdx + 1}</span>
                          </div>
                          <div className="text-xs font-medium text-[#0F172A] mt-1 truncate">
                            {ann.text || ann.placeholder || 'Annotation / Stroke'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {leftTab === 'outline' && (
                  <div className="space-y-1.5">
                    {pages.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => scrollToPage(idx)}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                          idx === currentPageIdx ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold' : 'bg-white text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {p.outlineTitle}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </aside>

        {/* ZONE D: Central Interactive Canvas */}
        <main
          ref={canvasScrollRef}
          onDragOver={(e) => {
            e.preventDefault();
          }}
          onDrop={async (e) => {
            e.preventDefault();
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length === 0) return;
            const pdfFile = dropped.find((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
            if (pdfFile) {
              const dt = new DataTransfer();
              dt.items.add(pdfFile);
              const fakeEvt = { target: { files: dt.files, value: '' } } as unknown as React.ChangeEvent<HTMLInputElement>;
              await handleImportPdf(fakeEvt, pages.length > 0);
              return;
            }
            const imgFiles = dropped.filter((f) => f.type.startsWith('image/'));
            if (imgFiles.length > 0) {
              const dt = new DataTransfer();
              imgFiles.forEach((f) => dt.items.add(f));
              const fakeEvt = { target: { files: dt.files, value: '' } } as unknown as React.ChangeEvent<HTMLInputElement>;
              await handleImagesToPdf(fakeEvt);
            }
          }}
          onMouseDown={(e) => {
            if ((spacePressed || activeTool === 'hand') && canvasScrollRef.current) {
              panStateRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                scrollLeft: canvasScrollRef.current.scrollLeft,
                scrollTop: canvasScrollRef.current.scrollTop,
              };
            }
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              setZoom((z) => Math.min(200, Math.max(50, z + (e.deltaY < 0 ? 10 : -10))));
            }
          }}
          className={`flex-1 relative overflow-auto p-6 sm:p-10 pb-24 ${spacePressed || activeTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''}`}
          style={{
            backgroundColor: isDark ? '#0B0F17' : '#F3F5F8',
            backgroundImage: isDark
              ? 'radial-gradient(#1E293B 1.25px, transparent 1.25px)'
              : 'radial-gradient(#E2E6EE 1.25px, transparent 1.25px)',
            backgroundSize: '20px 20px',
          }}
        >
          {showFieldsBanner && fillableFields.length > 0 && !gridView && (
            <div className="max-w-3xl mx-auto mb-5 px-4 py-2.5 rounded-2xl bg-white/90 backdrop-blur-md border border-[#E5E7EB] shadow-sm flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#0F172A]">
                <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
                <span>
                  This document contains <strong>{fillableFields.length} interactive fields</strong> ({filledCount} completed)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHighlightFields((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    highlightFields ? 'bg-[#EFF6FF] border-[#2563EB]/30 text-[#2563EB]' : 'bg-white border-[#CBD5E1] text-[#475569]'
                  }`}
                >
                  {highlightFields ? 'Fields Highlighted' : 'Highlight Fields'}
                </button>
                <button type="button" onClick={() => setShowFieldsBanner(false)} className="p-1 text-[#94A3B8] hover:text-[#0F172A] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {!gridView && fillableFields.length > 0 && (
            <button
              type="button"
              onClick={jumpToNextField}
              className="fixed top-1/2 -translate-y-1/2 z-30 hidden xl:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-bold shadow-lg cursor-pointer"
              style={{ left: railCollapsed ? '64px' : '260px' }}
            >
              Next Field <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}

          {mode === 'annotate' && !gridView && (
            <div className="fixed top-36 z-30 hidden lg:flex flex-col gap-1.5 p-2 rounded-2xl bg-white/92 backdrop-blur-md border border-[#E5E7EB] shadow-lg" style={{ left: railCollapsed ? '64px' : '260px' }}>
              {[
                { id: 'highlight' as SubTool, icon: Highlighter, label: 'Highlight' },
                { id: 'note' as SubTool, icon: StickyNote, label: 'Note' },
                { id: 'rect' as SubTool, icon: Square, label: 'Box' },
                { id: 'circle' as SubTool, icon: Circle, label: 'Circle' },
                { id: 'pen' as SubTool, icon: PenTool, label: 'Pen Draw' },
                { id: 'redact' as SubTool, icon: EyeOff, label: 'Redact' },
              ].map((d) => {
                const Icon = d.icon;
                return (
                  <button
                    key={d.id}
                    type="button"
                    title={d.label}
                    onClick={() => setActiveTool(d.id)}
                    className={`p-2 rounded-xl cursor-pointer ${activeTool === d.id ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#475569] hover:bg-[#F8FAFC]'}`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          )}

          {showColorPopover && (
            <div className="fixed right-8 top-32 w-64 bg-white/95 backdrop-blur-md border border-[#E5E7EB] rounded-2xl shadow-2xl p-4 z-40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F172A]">Color &amp; Properties</span>
                <button type="button" onClick={() => setShowColorPopover(false)} className="text-[#94A3B8] hover:text-[#0F172A] cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              </div>
              <div
                className="w-full h-24 rounded-xl border border-[#E5E7EB] cursor-crosshair"
                style={{ background: `linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, ${spectrumHex})` }}
                onClick={() => selectedObj && updateObject(selectedObj.id, { color: spectrumHex })}
              />
              <input type="color" value={spectrumHex} onChange={(e) => setSpectrumHex(e.target.value.toUpperCase())} className="w-full h-7 rounded cursor-pointer border-0" />
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-[#64748B]">Hex</span>
                <input type="text" value={spectrumHex} onChange={(e) => setSpectrumHex(e.target.value)} className="flex-1 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-xs font-mono text-[#0F172A]" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SAVED_SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onClick={() => { setSpectrumHex(sw); if (selectedObj) updateObject(selectedObj.id, { color: sw }); }}
                    className="w-6 h-6 rounded-full border border-[#CBD5E1] cursor-pointer"
                    style={{ backgroundColor: sw }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => { if (selectedObj) updateObject(selectedObj.id, { color: spectrumHex }); setShowColorPopover(false); }}
                className="w-full py-1.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                Apply
              </button>
            </div>
          )}

          {toastMsg && (
            <div className="fixed top-28 right-6 z-50 px-4 py-2.5 rounded-xl bg-[#0F172A] text-white text-xs font-semibold shadow-xl flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
              {toastMsg}
            </div>
          )}

          {pages.length === 0 ? (
            <div className="min-h-full flex items-center justify-center py-6">
              <div className="max-w-2xl w-full bg-white border border-[#E5E7EB] rounded-2xl shadow-lg p-7 text-center space-y-5">
                <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mx-auto">
                  <FileUp className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A]">Offline PDF Workspace &amp; Tools</h2>
                  <p className="text-xs text-[#64748B] mt-1">
                    100% browser-local &amp; offline — no server uploads, no cloud sync. Open a PDF, start blank, or pick an individual tool below.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <Upload className="w-4 h-4" /> Open PDF
                  </button>
                  <button
                    type="button"
                    onClick={handleAddBlankPage}
                    className="px-4 py-3 rounded-xl bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#CBD5E1] text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FilePlus2 className="w-4 h-4 text-[#2563EB]" /> Blank Page
                  </button>
                  <button
                    type="button"
                    onClick={() => imagesToPdfInputRef.current?.click()}
                    className="px-4 py-3 rounded-xl bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#CBD5E1] text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4 text-[#10B981]" /> Images → PDF
                  </button>
                </div>

                {/* Individual PDF Tools Quick Launcher */}
                <div className="pt-3 border-t border-[#E5E7EB] text-left">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-2">
                    Individual PDF Tools
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      { label: 'Rotate & Organize', icon: RotateCw, action: () => { setMode('organize'); setGridView(true); fileInputRef.current?.click(); } },
                      { label: 'Merge PDFs', icon: FileUp, action: () => { setMode('organize'); fileInputRef.current?.click(); } },
                      { label: 'Watermark & Stamp', icon: Stamp, action: () => { setMode('edit'); fileInputRef.current?.click(); } },
                      { label: 'Page Numbering', icon: Hash, action: () => { setMode('convert'); fileInputRef.current?.click(); } },
                      { label: 'Redact & Scrub', icon: EyeOff, action: () => { setMode('convert'); fileInputRef.current?.click(); } },
                      { label: 'PDF Compress', icon: Minimize2, action: () => { setMode('convert'); fileInputRef.current?.click(); } },
                    ].map((tool) => {
                      const Icon = tool.icon;
                      return (
                        <button
                          key={tool.label}
                          type="button"
                          onClick={tool.action}
                          className="px-3 py-2.5 rounded-xl bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E5E7EB] hover:border-[#2563EB]/40 text-left flex items-center gap-2 text-xs font-semibold text-[#0F172A] cursor-pointer transition-colors"
                        >
                          <Icon className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                          <span className="truncate">{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {localDocs.length > 0 && (
                  <div className="pt-3 border-t border-[#E5E7EB] text-left space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                        Local Saved Documents ({localDocs.length})
                      </span>
                      <button type="button" onClick={() => setSavedModalOpen(true)} className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer">
                        View all
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {localDocs.slice(0, 4).map((doc) => (
                        <div key={doc.id} className="px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-2">
                            <HardDrive className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                            <span className="text-xs font-semibold text-[#0F172A] truncate">{doc.title}</span>
                            <span className="text-[10px] text-[#94A3B8] shrink-0">{doc.pageCount}p</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleLoadSavedDoc(doc)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#2563EB] text-[11px] font-semibold text-[#2563EB] cursor-pointer shrink-0"
                          >
                            Edit
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : gridView ? (
            <div className="max-w-6xl mx-auto space-y-5">
              {selectedGridPages.length > 0 && (
                <div className="sticky top-0 z-20 px-4 py-2.5 rounded-2xl bg-white/95 backdrop-blur-md border border-[#2563EB]/30 shadow-md flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[#2563EB] tabular-nums">{selectedGridPages.length} pages selected</span>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => handleBulkGridAction('rotateLeft')} className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-xs font-semibold cursor-pointer inline-flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" /> Rotate Left</button>
                    <button type="button" onClick={() => handleBulkGridAction('rotateRight')} className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD5E1] text-xs font-semibold cursor-pointer inline-flex items-center gap-1"><RotateCw className="w-3.5 h-3.5" /> Rotate Right</button>
                    <button type="button" onClick={() => handleBulkGridAction('extract')} className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/30 text-[#2563EB] text-xs font-semibold cursor-pointer inline-flex items-center gap-1"><Scissors className="w-3.5 h-3.5" /> Extract</button>
                    <button type="button" onClick={() => handleBulkGridAction('delete')} className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5" /> Delete</button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {pages.map((p, idx) => {
                  const selected = selectedGridPages.includes(p.id);
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedGridPages((prev) => prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id])}
                      className={`group rounded-2xl bg-white p-3 cursor-pointer transition-all ${
                        selected ? 'border-2 border-[#2563EB] ring-4 ring-[#2563EB]/10 shadow-lg' : 'border border-[#E5E7EB] hover:border-[#CBD5E1] shadow-sm'
                      }`}
                    >
                      <div className="aspect-[3/4] rounded-xl bg-[#F8FAFC] border border-[#E5E7EB] p-2 flex flex-col justify-between overflow-hidden" style={{ transform: `rotate(${p.rotation}deg)` }}>
                        {p.bgImageUrl ? (
                          <img src={p.bgImageUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-contain" />
                        ) : (
                          <>
                            <div className="text-[10px] font-bold text-[#0F172A] truncate">{p.heading}</div>
                            <div className="space-y-1.5">
                              <div className="h-1.5 bg-[#E2E8F0] rounded w-full" />
                              <div className="h-1.5 bg-[#E2E8F0] rounded w-4/5" />
                              <div className="h-1.5 bg-[#E2E8F0] rounded w-3/5" />
                            </div>
                            <div className="text-[9px] font-mono text-[#64748B]">{p.sectionTag}</div>
                          </>
                        )}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs font-semibold text-[#475569] tabular-nums">
                        <span>Page {idx + 1}</span>
                        <button type="button" onClick={(e) => { e.stopPropagation(); setGridView(false); scrollToPage(idx); }} className="text-[#2563EB] text-[11px] hover:underline cursor-pointer">Open</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-6">
              {pages.map((p, idx) => {
                const pageObjs = objects.filter((o) => o.pageId === p.id);
                const scale = zoom / 100;
                const isPlacementTool = ['add_text', 'highlight', 'underline', 'note', 'rect', 'circle', 'redact'].includes(activeTool);
                const pageNumStr = formatPageNumberLabel(pageNumFormat, idx, pages.length);

                return (
                  <div
                    key={p.id}
                    ref={(el) => { pageRefs.current[p.id] = el; }}
                    onClick={() => setCurrentPageIdx(idx)}
                    style={{ width: `${Math.round(740 * scale)}px`, height: `${Math.round(980 * scale)}px` }}
                    className="relative shrink-0 transition-[width,height] duration-150"
                  >
                    <div
                      onMouseDown={(e) => {
                        if (spacePressed || activeTool === 'hand') return;
                        if (activeTool === 'pen') {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const xPct = ((e.clientX - rect.left) / rect.width) * 100;
                          const yPct = ((e.clientY - rect.top) / rect.height) * 100;
                          setPenDraft({ pageId: p.id, points: [[xPct, yPct]] });
                        }
                      }}
                      onMouseMove={(e) => {
                        if (penDraft && penDraft.pageId === p.id) {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const xPct = ((e.clientX - rect.left) / rect.width) * 100;
                          const yPct = ((e.clientY - rect.top) / rect.height) * 100;
                          setPenDraft((prev) => (prev ? { ...prev, points: [...prev.points, [xPct, yPct]] } : null));
                        }
                      }}
                      onMouseUp={() => {
                        if (penDraft && penDraft.pageId === p.id) {
                          if (penDraft.points.length > 1) {
                            const xs = penDraft.points.map((pt) => pt[0]);
                            const ys = penDraft.points.map((pt) => pt[1]);
                            const minX = Math.min(...xs);
                            const maxX = Math.max(...xs);
                            const minY = Math.min(...ys);
                            const maxY = Math.max(...ys);
                            const w = Math.max(4, maxX - minX);
                            const h = Math.max(3, maxY - minY);
                            const d = penDraft.points
                              .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${(((pt[0] - minX) / w) * 100).toFixed(1)} ${(((pt[1] - minY) / h) * 100).toFixed(1)}`)
                              .join(' ');
                            const penObj: DocObject = {
                              id: `pen-${Date.now()}`,
                              pageId: p.id,
                              kind: 'pen',
                              x: minX,
                              y: minY,
                              w,
                              h,
                              text: 'Freehand Ink',
                              svgPath: d,
                              fontFamily: 'Inter',
                              fontSize: 12,
                              color: spectrumHex || '#2563EB',
                              opacity: 100,
                              strokeWidth,
                            };
                            pushHistory(pages, [...objects, penObj]);
                            setSelectedId(penObj.id);
                          }
                          setPenDraft(null);
                        }
                      }}
                      onClick={(e) => {
                        if (spacePressed || activeTool === 'hand' || activeTool === 'pen') return;
                        if (isPlacementTool) {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const xPct = ((e.clientX - rect.left) / rect.width) * 100;
                          const yPct = ((e.clientY - rect.top) / rect.height) * 100;
                          const mapKind: Record<string, { kind: DocObject['kind']; text: string }> = {
                            add_text: { kind: 'text', text: 'New text block' },
                            highlight: { kind: 'highlight', text: 'Highlight' },
                            underline: { kind: 'underline', text: 'Underlined text' },
                            note: { kind: 'note', text: 'Reviewer note...' },
                            rect: { kind: 'rect', text: '' },
                            circle: { kind: 'circle', text: '' },
                            redact: { kind: 'redact', text: 'REDACTED' },
                          };
                          const cfg = mapKind[activeTool];
                          if (cfg) placeObjectAt(p.id, xPct, yPct, cfg.kind, cfg.text);
                          return;
                        }
                        if (e.target === e.currentTarget) {
                          setEditingTextId(null);
                          setSelectedId(null);
                        }
                      }}
                      style={{
                        width: '740px',
                        height: '980px',
                        transform: `scale(${scale}) rotate(${p.rotation}deg)`,
                        transformOrigin: 'top left',
                        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.08)',
                      }}
                      className={`bg-white border rounded-sm relative overflow-hidden ${activeTool === 'pen' || isPlacementTool ? 'cursor-crosshair' : ''} ${
                        idx === currentPageIdx ? 'border-[#CBD5E1]' : 'border-[#E5E7EB]'
                      }`}
                    >
                      {p.bgImageUrl && (
                        <img src={p.bgImageUrl} alt={`Page ${idx + 1}`} className="absolute inset-0 w-full h-full object-contain pointer-events-none" />
                      )}

                      {penDraft && penDraft.pageId === p.id && penDraft.points.length > 1 && (
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none z-30">
                          <polyline fill="none" stroke={spectrumHex || '#2563EB'} strokeWidth={0.4 * strokeWidth} strokeLinecap="round" strokeLinejoin="round" points={penDraft.points.map((pt) => `${pt[0]},${pt[1]}`).join(' ')} />
                        </svg>
                      )}

                      {watermarkText.trim() && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none">
                          <span className="text-5xl font-black tracking-widest text-[#94A3B8]/25 -rotate-35 uppercase">{watermarkText}</span>
                        </div>
                      )}

                      {pageObjs.map((obj) => {
                        const isSelected = obj.id === selectedId;
                        const isEditing = obj.id === editingTextId;
                        const isField = obj.kind === 'field' || obj.kind === 'signature';
                        const isHighlightedField = isField && highlightFields;

                        return (
                          <div
                            key={obj.id}
                            onMouseDown={(e) => {
                              if (spacePressed || activeTool === 'hand' || activeTool === 'pen' || isEditing) return;
                              e.stopPropagation();
                              setSelectedId(obj.id);
                              setCurrentPageIdx(idx);
                              const pageEl = pageRefs.current[p.id];
                              if (pageEl) {
                                dragObjRef.current = {
                                  active: true,
                                  objId: obj.id,
                                  mode: 'move',
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  origX: obj.x,
                                  origY: obj.y,
                                  origW: obj.w,
                                  origH: obj.h,
                                  pageW: pageEl.clientWidth,
                                  pageH: pageEl.clientHeight,
                                };
                              }
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(obj.id);
                              setEditingTextId(obj.id);
                            }}
                            style={{
                              left: `${obj.x}%`,
                              top: `${obj.y}%`,
                              width: `${obj.w}%`,
                              height: obj.kind === 'pen' || obj.kind === 'rect' || obj.kind === 'circle' || obj.kind === 'image' || obj.kind === 'redact' ? `${obj.h}%` : undefined,
                              minHeight: `${obj.h}%`,
                              opacity: obj.opacity / 100,
                            }}
                            className={`absolute group transition-shadow ${isEditing ? 'cursor-text' : 'cursor-move'} ${
                              isSelected
                                ? 'ring-2 ring-[#2563EB] bg-white/80 z-20'
                                : isHighlightedField
                                  ? 'ring-1 ring-[#F59E0B]/60 bg-[#FEF3C7]/45 hover:ring-[#2563EB]'
                                  : 'hover:ring-1 hover:ring-[#2563EB]/40'
                            } rounded px-2 py-1`}
                          >
                            {isSelected && isField && (
                              <div className="absolute -top-8 left-0 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] border border-[#F59E0B]/40 text-[#92400E] text-[10px] font-bold shadow-sm flex items-center gap-1.5 whitespace-nowrap">
                                <span>{obj.text.trim() ? 'Double-click to edit' : 'Enter text'}</span>
                                <button type="button" onClick={(e) => { e.stopPropagation(); setSelectedId(null); }} className="hover:text-[#0F172A] cursor-pointer">×</button>
                              </div>
                            )}

                            {isSelected && (
                              <div className="absolute -bottom-6 right-0 px-2 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-bold shadow pointer-events-none">You</div>
                            )}

                            {isSelected &&
                              (['nw', 'ne', 'sw', 'se'] as ResizeHandle[]).map((handle) => {
                                const posClass =
                                  handle === 'nw'
                                    ? '-top-1 -left-1 cursor-nwse-resize'
                                    : handle === 'ne'
                                      ? '-top-1 -right-1 cursor-nesw-resize'
                                      : handle === 'sw'
                                        ? '-bottom-1 -left-1 cursor-nesw-resize'
                                        : '-bottom-1 -right-1 cursor-nwse-resize';
                                return (
                                  <span
                                    key={handle}
                                    onMouseDown={(e) => {
                                      e.stopPropagation();
                                      const pageEl = pageRefs.current[p.id];
                                      if (pageEl) {
                                        dragObjRef.current = {
                                          active: true,
                                          objId: obj.id,
                                          mode: handle,
                                          startX: e.clientX,
                                          startY: e.clientY,
                                          origX: obj.x,
                                          origY: obj.y,
                                          origW: obj.w,
                                          origH: obj.h,
                                          pageW: pageEl.clientWidth,
                                          pageH: pageEl.clientHeight,
                                        };
                                      }
                                    }}
                                    className={`w-2.5 h-2.5 rounded-full bg-white border-2 border-[#2563EB] absolute z-30 ${posClass}`}
                                  />
                                );
                              })}

                            {obj.kind === 'highlight' ? (
                              <div className="w-full h-5 rounded" style={{ backgroundColor: obj.color }} />
                            ) : obj.kind === 'redact' ? (
                              <div className="w-full h-full min-h-[20px] bg-[#0F172A] rounded-xs" />
                            ) : obj.kind === 'underline' ? (
                              <div className="w-full pt-4 border-b-2" style={{ borderColor: obj.color }} />
                            ) : obj.kind === 'rect' ? (
                              <div className="w-full h-full min-h-[44px] rounded border-2" style={{ borderColor: obj.color, borderWidth: `${obj.strokeWidth || 2}px` }} />
                            ) : obj.kind === 'circle' ? (
                              <div className="w-full h-full min-h-[44px] rounded-full border-2" style={{ borderColor: obj.color, borderWidth: `${obj.strokeWidth || 2}px` }} />
                            ) : obj.kind === 'pen' && obj.svgPath ? (
                              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                                <path d={obj.svgPath} fill="none" stroke={obj.color} strokeWidth={(obj.strokeWidth || 2.5) * 1.6} strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            ) : obj.kind === 'note' ? (
                              <div className="p-2 rounded-xl bg-[#F5F3FF] border border-[#8B5CF6]/40 text-xs text-[#4C1D95]">
                                {isEditing ? (
                                  <textarea autoFocus value={obj.text} onChange={(e) => updateObject(obj.id, { text: e.target.value })} onBlur={() => setEditingTextId(null)} rows={2} className="w-full bg-transparent outline-none resize-none" />
                                ) : (
                                  <div>{obj.text || 'Double-click to edit note'}</div>
                                )}
                              </div>
                            ) : (obj.kind === 'image' || obj.kind === 'signature') && obj.imageUrl ? (
                              <img src={obj.imageUrl} alt={obj.text} className="w-full h-full object-contain rounded pointer-events-none" />
                            ) : isEditing ? (
                              <textarea
                                autoFocus
                                value={obj.text}
                                placeholder={obj.placeholder}
                                onChange={(e) => updateObject(obj.id, { text: e.target.value })}
                                onBlur={() => setEditingTextId(null)}
                                rows={Math.max(1, Math.ceil(obj.text.length / 44))}
                                style={{
                                  fontFamily: obj.fontFamily,
                                  fontSize: `${obj.fontSize}px`,
                                  color: obj.color,
                                  fontWeight: obj.bold ? 700 : 400,
                                  fontStyle: obj.italic ? 'italic' : 'normal',
                                  textDecoration: [obj.underline ? 'underline' : '', obj.strike ? 'line-through' : ''].filter(Boolean).join(' '),
                                  textAlign: obj.align || 'left',
                                  lineHeight: obj.lineHeight || 1.45,
                                }}
                                className="w-full bg-transparent outline-none resize-none"
                              />
                            ) : (
                              <div
                                style={{
                                  fontFamily: obj.fontFamily,
                                  fontSize: `${obj.fontSize}px`,
                                  color: obj.text ? obj.color : '#94A3B8',
                                  fontWeight: obj.bold ? 700 : 400,
                                  fontStyle: obj.italic ? 'italic' : 'normal',
                                  textDecoration: [obj.underline ? 'underline' : '', obj.strike ? 'line-through' : ''].filter(Boolean).join(' '),
                                  textAlign: obj.align || 'left',
                                  lineHeight: obj.lineHeight || 1.45,
                                }}
                                className="whitespace-pre-wrap"
                              >
                                {obj.text || obj.placeholder || 'Double-click to edit'}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <div className="absolute bottom-4 inset-x-10 flex items-center justify-between text-[10px] text-[#94A3B8] font-mono pointer-events-none">
                        <span>{docTitle}</span>
                        <span>{pageNumStr || `Page ${idx + 1} of ${pages.length}`}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* ZONE E: Floating Bottom Viewport Pill */}
      <div
        className="fixed bottom-5 left-1/2 -translate-x-1/2 h-[40px] px-3 rounded-full border border-[#E5E7EB] flex items-center gap-2 z-30 tabular-nums"
        style={{
          background: 'rgba(255, 255, 255, 0.92)',
          backdropFilter: 'blur(12px)',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
        }}
      >
        <div className="flex items-center bg-[#F1F5F9] p-0.5 rounded-full">
          <button type="button" onClick={() => setActiveTool('select')} title="Select Cursor" className={`p-1.5 rounded-full cursor-pointer ${activeTool !== 'hand' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#475569]'}`}>
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setActiveTool('hand')} title="Hand / Pan (Space + Drag)" className={`p-1.5 rounded-full cursor-pointer ${activeTool === 'hand' ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#475569]'}`}>
            <Hand className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-4 bg-[#E5E7EB]" />

        <div className="flex items-center gap-1 text-xs font-semibold text-[#0F172A]">
          <button type="button" onClick={() => scrollToPage(Math.max(0, currentPageIdx - 1))} disabled={currentPageIdx === 0} className="p-1 rounded-full hover:bg-[#F1F5F9] disabled:opacity-35 cursor-pointer">
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <input
            type="number"
            min={pages.length === 0 ? 0 : 1}
            max={pages.length}
            value={pages.length === 0 ? 0 : currentPageIdx + 1}
            onChange={(e) => pages.length > 0 && scrollToPage(Math.min(pages.length, Math.max(1, Number(e.target.value) || 1)) - 1)}
            className="w-8 text-center bg-[#F8FAFC] border border-[#E5E7EB] rounded text-xs font-bold outline-none"
          />
          <span className="text-[#64748B]">/ {pages.length}</span>
          <button type="button" onClick={() => scrollToPage(Math.min(pages.length - 1, currentPageIdx + 1))} disabled={currentPageIdx >= pages.length - 1} className="p-1 rounded-full hover:bg-[#F1F5F9] disabled:opacity-35 cursor-pointer">
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-4 bg-[#E5E7EB]" />

        <div className="flex items-center gap-1 text-xs font-semibold text-[#0F172A]">
          <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 10))} className="w-6 h-6 rounded-full hover:bg-[#F1F5F9] flex items-center justify-center cursor-pointer">-</button>
          <span className="w-10 text-center">{zoom}%</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(200, z + 10))} className="w-6 h-6 rounded-full hover:bg-[#F1F5F9] flex items-center justify-center cursor-pointer">+</button>
          <button type="button" onClick={handleFitToWidth} title="Fit to Width" className="p-1.5 rounded-full hover:bg-[#F1F5F9] text-[#475569] cursor-pointer">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="w-px h-4 bg-[#E5E7EB]" />

        <div className="flex items-center bg-[#F1F5F9] p-0.5 rounded-full">
          <button type="button" onClick={() => setGridView(false)} title="Scroll View" className={`p-1.5 rounded-full cursor-pointer ${!gridView ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#475569]'}`}>
            <ScrollText className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setGridView(true)} title="Organize Grid View" className={`p-1.5 rounded-full cursor-pointer ${gridView ? 'bg-white text-[#2563EB] shadow-2xs' : 'text-[#475569]'}`}>
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

// Copyright (c) 2026 Isuru Sameera (https://adins.lk)
