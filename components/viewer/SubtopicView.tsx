"use client";

import React, { useState, useEffect } from "react";
import { Subtopic, Citation } from "@/types/syllabus";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import dynamic from "next/dynamic";
import ImageLightbox from "./ImageLightbox";
import { CheckCircle2, Circle, BookOpen, Monitor, AlignLeft, ChevronLeft, ChevronRight, Sparkles, Lightbulb, ZoomIn, X, Image as ImageIcon } from "lucide-react";
import { explainSubtopicConcept } from "@/lib/gemini";

const SandpackPlayground = dynamic(() => import("./SandpackPlayground"), {
  ssr: false,
  loading: () => (
    <div className="flex h-64 w-full items-center justify-center rounded-2xl border border-[#2E2E34] bg-[#141416] p-6 text-center shadow-inner my-4">
      <div className="space-y-3">
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#EAEAE6] border-t-transparent" />
        <p className="text-xs font-mono text-[#A1A1AA]">Loading interactive code environment...</p>
      </div>
    </div>
  ),
});

interface Props {
  subtopic: Subtopic;
  citationsMap: Record<string, Citation>;
  onSelectCitation: (citation: Citation) => void;
  isCompleted: boolean;
  onToggleComplete: () => void;
  onPrevSubtopic?: () => void;
  onNextSubtopic?: () => void;
  currentIndex?: number;
  totalSubtopics?: number;
}

export default function SubtopicView({
  subtopic,
  citationsMap,
  onSelectCitation,
  isCompleted,
  onToggleComplete,
  onPrevSubtopic,
  onNextSubtopic,
  currentIndex = 1,
  totalSubtopics = 1,
}: Props) {
  const [viewMode, setViewMode] = useState<'slide' | 'continuous'>('slide');
  const [explanation, setExplanation] = useState<{ summary: string; keyPoints: string[]; realWorldExample: string } | null>(null);
  const [loadingExplanation, setLoadingExplanation] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);

  useEffect(() => {
    setExplanation(null);
    setShowExplanation(false);
  }, [subtopic?.id]);

  const handleExplainConcept = async () => {
    if (explanation) {
      setShowExplanation(!showExplanation);
      return;
    }
    setLoadingExplanation(true);
    setShowExplanation(true);
    try {
      const data = await explainSubtopicConcept({
        subtopicTitle: subtopic.title,
        markdownContent: subtopic.contentMarkdown || ""
      });
      setExplanation(data);
    } catch (err) {
      console.error("Failed to generate AI concept explanation:", err);
    } finally {
      setLoadingExplanation(false);
    }
  };

  // Keyboard Left / Right arrow navigation for slides
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (viewMode !== 'slide') return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.key === "ArrowLeft" && onPrevSubtopic) {
        onPrevSubtopic();
      } else if (e.key === "ArrowRight" && onNextSubtopic) {
        onNextSubtopic();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [viewMode, onPrevSubtopic, onNextSubtopic]);

  // Highlight terms in text based on citations map
  const renderMarkdownWithCitations = (content: string) => {
    if (!content) return "";
    const termKeys = citationsMap ? Object.keys(citationsMap) : [];
    if (termKeys.length === 0) return content;

    const pattern = new RegExp(`\\b(${termKeys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join("|")})\\b`, "gi");
    const parts = content.split(pattern);
    return parts.map((part, idx) => {
      const lower = part.toLowerCase();
      if (citationsMap[lower]) {
        const citation = citationsMap[lower];
        return (
          <span
            key={idx}
            onClick={() => onSelectCitation(citation)}
            className="font-bold italic underline decoration-[#EA580C] decoration-2 underline-offset-4 text-[#EA580C] cursor-pointer hover:bg-orange-100 rounded px-1 transition-colors citation-highlight"
            title={`Click for Explanation: ${citation.term}`}
          >
            {part}
          </span>
        );
      }
      return part;
    });
  };

  // Parse HTML formatting tags (<u>, <sup>, <sub>, <div align="...">, etc.) inside text nodes
  const parseInlineHtmlAndCitations = (text: string): React.ReactNode => {
    if (!text) return text;

    const tagRegex = /<(u|ins|sup|sub|div|span|strong|b|blockquote)([^>]*)>([\s\S]*?)<\/\1>/gi;
    if (!tagRegex.test(text)) {
      return renderMarkdownWithCitations(text);
    }
    tagRegex.lastIndex = 0;

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match;

    while ((match = tagRegex.exec(text)) !== null) {
      const [fullMatch, tagName, attrString, innerContent] = match;
      const matchIndex = match.index;

      if (matchIndex > lastIndex) {
        const preceding = text.substring(lastIndex, matchIndex);
        parts.push(renderMarkdownWithCitations(preceding));
      }

      const tagLower = tagName.toLowerCase();
      const parsedInner = parseInlineHtmlAndCitations(innerContent);

      if (tagLower === "strong" || tagLower === "b") {
        parts.push(
          <strong key={matchIndex} className="font-bold text-[#CA8A04]">
            {parsedInner}
          </strong>
        );
      } else if (tagLower === "blockquote") {
        parts.push(
          <blockquote key={matchIndex} className="my-3 pl-4 border-l-2 border-[#EAEAE6]/50 bg-[#EAEAE6]/5 p-2 rounded-r-lg text-sm text-[#EAEAE6]">
            {parsedInner}
          </blockquote>
        );
      } else if (tagLower === "u" || tagLower === "ins") {
        parts.push(
          <u key={matchIndex} className="underline underline-offset-4 decoration-[#EAEAE6] decoration-2 text-white font-medium">
            {parsedInner}
          </u>
        );
      } else if (tagLower === "sup") {
        parts.push(
          <sup key={matchIndex} className="text-[0.75em] leading-none align-super font-mono text-[#EAEAE6] font-bold px-0.5">
            {parsedInner}
          </sup>
        );
      } else if (tagLower === "sub") {
        parts.push(
          <sub key={matchIndex} className="text-[0.75em] leading-none align-sub font-mono text-[#EAEAE6] font-bold px-0.5">
            {parsedInner}
          </sub>
        );
      } else if (tagLower === "div" || tagLower === "span") {
        const isBlock = tagLower === "div";
        let alignClass = "";
        if (/align=["']?center/i.test(attrString) || /text-align:\s*center/i.test(attrString)) {
          alignClass = isBlock ? "text-center my-2 w-full block" : "block text-center";
        } else if (/align=["']?right/i.test(attrString) || /text-align:\s*right/i.test(attrString)) {
          alignClass = isBlock ? "text-right my-2 w-full block" : "block text-right";
        } else if (/align=["']?justify/i.test(attrString) || /text-align:\s*justify/i.test(attrString)) {
          alignClass = isBlock ? "text-justify my-2 w-full block" : "block text-justify";
        } else if (/align=["']?left/i.test(attrString) || /text-align:\s*left/i.test(attrString)) {
          alignClass = isBlock ? "text-left my-2 w-full block" : "block text-left";
        }

        let indentClass = "";
        if (/margin-left|padding-left|indent/i.test(attrString)) {
          indentClass = "pl-6 border-l-2 border-[#EAEAE6]/40 bg-[#EAEAE6]/5 p-3 rounded-r-xl my-3";
        }

        const Component = isBlock ? 'div' : 'span';
        parts.push(
          <Component key={matchIndex} className={`${alignClass} ${indentClass}`}>
            {parsedInner}
          </Component>
        );
      }

      lastIndex = matchIndex + fullMatch.length;
    }

    if (lastIndex < text.length) {
      const trailing = text.substring(lastIndex);
      parts.push(renderMarkdownWithCitations(trailing));
    }

    return parts;
  };

  const recursivelyRenderCitations = (node: React.ReactNode): React.ReactNode => {
    if (typeof node === "string") {
      return parseInlineHtmlAndCitations(node);
    }
    if (Array.isArray(node)) {
      return node.map((n, i) => <React.Fragment key={i}>{recursivelyRenderCitations(n)}</React.Fragment>);
    }
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      if (node.props && node.props.children) {
        return React.cloneElement(node, {
          ...node.props,
          children: recursivelyRenderCitations(node.props.children)
        });
      }
    }
    return node;
  };

  const safeUrlTransform = (url: string) => {
    if (!url) return "";
    const clean = url.trim();
    if (/^(javascript|vbscript|data:text\/html)/i.test(clean)) {
      return "";
    }
    return clean;
  };

  function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
    const [hasError, setHasError] = useState(false);
    const [isZoomed, setIsZoomed] = useState(false);

    // Clean up data URLs that may have accidental whitespace or linebreaks
    const cleanSrc = React.useMemo(() => {
      if (!src) return "";
      const trimmed = src.trim();
      if (trimmed.startsWith("data:image/")) {
        const commaIdx = trimmed.indexOf(",");
        if (commaIdx !== -1) {
          const prefix = trimmed.slice(0, commaIdx + 1);
          const base64Data = trimmed.slice(commaIdx + 1).replace(/\s+/g, "");
          return prefix + base64Data;
        }
      }
      return trimmed;
    }, [src]);

    if (hasError || !cleanSrc) {
      return (
        <div className="my-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center max-w-lg mx-auto">
          <div className="flex items-center justify-center text-slate-400 mb-1">
            <ImageIcon className="w-6 h-6" />
          </div>
          <p className="text-xs font-mono text-slate-500">{alt || "Educational illustration not available"}</p>
        </div>
      );
    }

    return (
      <>
        <figure className="my-5 max-w-2xl mx-auto rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs group">
          <div 
            onClick={() => setIsZoomed(true)} 
            className="relative overflow-hidden rounded-lg cursor-zoom-in bg-slate-50 flex items-center justify-center"
          >
            <img
              src={cleanSrc}
              alt={alt || "Curriculum Visual"}
              onError={() => setHasError(true)}
              className="max-h-96 w-auto object-contain mx-auto transition-transform duration-200 group-hover:scale-[1.01]"
              loading="lazy"
            />
            <div className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 text-white text-[10px] font-mono px-2 py-1 rounded-md flex items-center gap-1 backdrop-blur-xs">
              <ZoomIn className="w-3 h-3" />
              <span>Click to Zoom</span>
            </div>
          </div>
          {alt && alt !== "Syllabus image" && alt !== "Curriculum Visual" && (
            <figcaption className="mt-2 text-center text-xs font-mono text-slate-500 italic">
              {alt}
            </figcaption>
          )}
        </figure>

        {isZoomed && (
          <div 
            onClick={() => setIsZoomed(false)} 
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm cursor-zoom-out"
          >
            <div className="relative max-h-[92vh] max-w-[92vw] overflow-hidden rounded-2xl bg-white p-2 shadow-2xl">
              <button 
                onClick={() => setIsZoomed(false)} 
                className="absolute top-3 right-3 z-10 rounded-full bg-black/70 text-white p-1.5 hover:bg-black transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
              <img 
                src={cleanSrc} 
                alt={alt || "Zoomed view"} 
                className="max-h-[85vh] max-w-[90vw] object-contain mx-auto rounded-xl"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  // Custom components for ReactMarkdown to make lists & sections visually engaging
  const slideMarkdownComponents = {
    p: ({ children }: any) => <p className="my-4 text-black text-base leading-relaxed">{recursivelyRenderCitations(children)}</p>,
    strong: ({ children }: any) => (
      <strong className="font-bold text-[#CA8A04]">
        {recursivelyRenderCitations(children)}
      </strong>
    ),
    b: ({ children }: any) => (
      <strong className="font-bold text-[#CA8A04]">
        {recursivelyRenderCitations(children)}
      </strong>
    ),
    u: ({ children }: any) => <u className="underline underline-offset-4 decoration-[#EAEAE6] decoration-2 text-black font-medium">{recursivelyRenderCitations(children)}</u>,
    ins: ({ children }: any) => <u className="underline underline-offset-4 decoration-[#EAEAE6] decoration-2 text-black font-medium">{recursivelyRenderCitations(children)}</u>,
    sup: ({ children }: any) => <sup className="text-[0.75em] leading-none align-super font-mono text-[#EAEAE6] font-bold px-0.5">{recursivelyRenderCitations(children)}</sup>,
    sub: ({ children }: any) => <sub className="text-[0.75em] leading-none align-sub font-mono text-[#EAEAE6] font-bold px-0.5">{recursivelyRenderCitations(children)}</sub>,
    div: ({ align, style, children, className }: any) => {
      let alignClass = "";
      if (align === "center" || style?.textAlign === "center") alignClass = "text-center my-2 w-full block";
      else if (align === "right" || style?.textAlign === "right") alignClass = "text-right my-2 w-full block";
      else if (align === "justify" || style?.textAlign === "justify") alignClass = "text-justify my-2 w-full block";
      else if (align === "left" || style?.textAlign === "left") alignClass = "text-left my-2 w-full block";

      let indentClass = "";
      if (style?.marginLeft || style?.paddingLeft || className?.includes("indent") || className?.includes("visual-indent")) {
        indentClass = "pl-6 border-l-2 border-[#EAEAE6]/40 bg-[#EAEAE6]/5 p-3 rounded-r-xl my-3";
      }

      return (
        <div className={`${alignClass} ${indentClass} ${className || ""}`}>
          {recursivelyRenderCitations(children)}
        </div>
      );
    },
    span: ({ align, style, children, className }: any) => {
      let alignClass = "";
      if (align === "center" || style?.textAlign === "center") alignClass = "block text-center";
      else if (align === "right" || style?.textAlign === "right") alignClass = "block text-right";
      else if (align === "justify" || style?.textAlign === "justify") alignClass = "block text-justify";

      return (
        <span className={`${alignClass} ${className || ""}`} style={style}>
          {recursivelyRenderCitations(children)}
        </span>
      );
    },
    h3: ({ children }: any) => (
      <div className="mt-8 mb-4 border-l-4 border-[#EAEAE6] bg-[#EAEAE6]/10 p-3 rounded-r-xl">
        <h3 className="text-lg md:text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#EAEAE6]" />
          <span>{recursivelyRenderCitations(children)}</span>
        </h3>
      </div>
    ),
    blockquote: ({ children }: any) => (
      <div className="my-6 rounded-2xl border border-[#EAEAE6]/40 bg-gradient-to-r from-[#EAEAE6]/10 to-[#10B981]/10 p-5 shadow-xs">
        <div className="flex items-center space-x-2 text-xs font-mono font-bold text-[#EAEAE6] uppercase tracking-wider mb-2">
          <Lightbulb className="w-4 h-4 text-[#EA580C]" />
          <span>Key Curriculum Insight</span>
        </div>
        <div className="italic text-slate-900 text-sm md:text-base leading-relaxed">
          {recursivelyRenderCitations(children)}
        </div>
      </div>
    ),
    ol: ({ children }: any) => <div className="my-3 space-y-2">{children}</div>,
    ul: ({ children }: any) => <div className="my-3 space-y-2">{children}</div>,
    li: ({ children }: any) => (
      <p className="my-2 text-black text-sm md:text-base leading-relaxed">
        {recursivelyRenderCitations(children)}
      </p>
    ),
    img: ({ src, alt }: any) => <MarkdownImage src={src} alt={alt} />,
  };

  return (
    <div className="mx-auto max-w-5xl px-2.5 sm:px-6 py-4 sm:py-6 md:px-8 relative w-full min-w-0 overflow-x-hidden">

      {/* Presentation View Mode Switcher Header */}
      <div className="flex flex-col xs:flex-row sm:items-center justify-between gap-3 bg-[#1C1C1F]/75 backdrop-blur-md p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-[#2E2E34]/70 shadow-xl mb-4 sm:mb-6">
        <div className="flex items-center space-x-2 text-xs font-mono text-[#A1A1AA]">
          <Sparkles className="h-4 w-4 text-[#EAEAE6] shrink-0" />
          <span className="hidden xs:inline">Mode:</span>
          <span className="text-white font-bold">{viewMode === 'slide' ? 'Slide Deck' : 'Continuous'}</span>
        </div>

        <div className="flex items-center space-x-1.5 sm:space-x-2 bg-[#141416]/50 backdrop-blur-md p-1 rounded-xl border border-[#2E2E34]/60 self-stretch xs:self-auto justify-center">
          <button
            onClick={() => setViewMode('slide')}
            className={`flex-1 xs:flex-initial inline-flex items-center justify-center space-x-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition-all ${
              viewMode === 'slide'
                ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                : "text-[#A1A1AA] hover:text-white"
            }`}
          >
            <Monitor className="h-3.5 w-3.5 shrink-0" />
            <span>Slide Deck</span>
          </button>

          <button
            onClick={() => setViewMode('continuous')}
            className={`flex-1 xs:flex-initial inline-flex items-center justify-center space-x-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-bold transition-all ${
              viewMode === 'continuous'
                ? "bg-[#EAEAE6] text-[#141416] shadow-md"
                : "text-[#A1A1AA] hover:text-white"
            }`}
          >
            <AlignLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Page View</span>
          </button>
        </div>
      </div>

      {/* RENDER MODE 1: SLIDE DECK PRESENTATION MODE */}
      {viewMode === 'slide' ? (
        <div className="relative space-y-4 sm:space-y-6 w-full min-w-0">
          {/* Main Presentation Slide Canvas Card */}
          <div className="relative rounded-2xl sm:rounded-3xl border border-[#EAEAE6]/40 bg-gradient-to-b from-[#1C1C1F] via-[#141416] to-[#141416] p-3.5 sm:p-6 md:p-10 shadow-2xl overflow-hidden min-h-[350px] w-full min-w-0">
            {/* Slide Header & Progress */}
            <div className="flex items-center justify-between border-b border-[#2E2E34] pb-3 sm:pb-4 mb-4 sm:mb-6 gap-2">
              <div className="flex items-center space-x-2 text-xs font-mono text-[#EAEAE6] min-w-0 truncate">
                <span className="bg-[#EAEAE6]/15 px-2 sm:px-2.5 py-1 rounded-md border border-[#EAEAE6]/30 font-bold uppercase tracking-wider text-[10px] sm:text-xs shrink-0">
                  Slide {currentIndex}/{totalSubtopics}
                </span>
                <span className="text-[#A1A1AA] hidden sm:inline">•</span>
                <span className="text-[#A1A1AA] hidden sm:inline truncate">Use ← → Arrow Keys</span>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleExplainConcept}
                  className="inline-flex items-center space-x-1.5 rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold transition-all bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 shrink-0 shadow-sm"
                  title="Explain this technical concept with AI"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{loadingExplanation ? "Analyzing..." : showExplanation ? "Hide Explanation" : "✨ Explain Concept"}</span>
                </button>

                <button
                  onClick={onToggleComplete}
                  className={`inline-flex items-center space-x-1.5 rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold transition-all shrink-0 ${
                    isCompleted
                      ? "bg-emerald-500 text-[#141416] border border-emerald-400 shadow-sm"
                      : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500 hover:text-[#141416]"
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#141416]" /> : <Circle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                  <span>{isCompleted ? "Completed" : "Mark Complete"}</span>
                </button>
              </div>
            </div>

            {/* Slide Subtopic Title */}
            <div className="mb-4 sm:mb-6">
              <span className="text-[10px] sm:text-xs font-mono text-[#A1A1AA] uppercase tracking-wider">
                Level 5 Subtopic
              </span>
              <h1 className="text-xl sm:text-2xl md:text-4xl font-extrabold text-white tracking-tight mt-1 leading-tight break-words">
                {subtopic.title}
              </h1>
            </div>

            {/* AI Concept Explainer Card */}
            {showExplanation && (
              <div className="mb-4 sm:mb-6 rounded-2xl border border-indigo-500/40 bg-gradient-to-br from-indigo-950/70 via-[#141416] to-purple-950/40 p-4 sm:p-6 shadow-xl backdrop-blur-md">
                <div className="flex items-center justify-between border-b border-indigo-500/20 pb-3 mb-3">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="h-4 w-4 text-indigo-400" />
                    <h4 className="text-xs sm:text-sm font-bold text-indigo-200 uppercase tracking-wider font-mono">
                      AI Concept Explainer & Exam Summary
                    </h4>
                  </div>
                  <button
                    onClick={() => setShowExplanation(false)}
                    className="rounded-lg p-1 text-indigo-400/60 hover:text-white hover:bg-indigo-500/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {loadingExplanation ? (
                  <div className="flex items-center space-x-3 py-4 text-indigo-300">
                    <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
                    <span className="text-xs font-semibold">Study Engine AI is synthesizing key concepts, exam tips, and real-world analogies...</span>
                  </div>
                ) : explanation ? (
                  <div className="space-y-3.5 text-xs sm:text-sm">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-indigo-400 tracking-wider">Quick Breakdown:</span>
                      <p className="text-slate-200 mt-1 leading-relaxed">{explanation.summary}</p>
                    </div>

                    {explanation.keyPoints?.length > 0 && (
                      <div>
                        <span className="text-[10px] font-bold uppercase text-indigo-400 tracking-wider">Must-Know Exam Points:</span>
                        <ul className="mt-1.5 space-y-1 list-disc list-inside text-slate-300">
                          {explanation.keyPoints.map((pt, i) => (
                            <li key={i} className="leading-relaxed">{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {explanation.realWorldExample && (
                      <div className="rounded-xl bg-indigo-500/10 border border-indigo-500/20 p-3">
                        <span className="text-[10px] font-bold uppercase text-indigo-300 tracking-wider flex items-center gap-1">
                          <Lightbulb className="h-3 w-3" /> Real-World Analogy:
                        </span>
                        <p className="text-xs text-indigo-200/90 mt-1 leading-relaxed">{explanation.realWorldExample}</p>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* Slide Smart Markdown Content (Rendered on White Paper Sheet) */}
            <div className="bg-white rounded-xl sm:rounded-2xl p-4 sm:p-6 md:p-8 text-black shadow-lg border border-slate-200 visual-word-sheet my-3 sm:my-4 overflow-x-auto break-words w-full">
              <ReactMarkdown 
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeRaw]}
                urlTransform={safeUrlTransform}
                components={slideMarkdownComponents}
              >
                {subtopic?.contentMarkdown || ""}
              </ReactMarkdown>
            </div>

            {/* Code Playground inside Slide */}
            {subtopic.codeSnippet && (
              <div className="mt-8">
                <SandpackPlayground snippet={subtopic.codeSnippet} />
              </div>
            )}

            {/* Graphics inside Slide */}
            {subtopic.images && subtopic.images.length > 0 && (
              <div className="mt-8 space-y-4">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Graphic Diagram
                </h4>
                {subtopic.images.map((img) => (
                  <ImageLightbox key={img.id} image={img} />
                ))}
              </div>
            )}

            {/* Slide Technical Citations Drawer */}
            {subtopic.citations && subtopic.citations.length > 0 && (
              <div className="mt-8 rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/5 p-4">
                <div className="flex items-center space-x-2 text-xs font-bold text-[#F59E0B] uppercase tracking-wider font-mono mb-2">
                  <BookOpen className="w-4 h-4" />
                  <span>Technical Citations ({subtopic.citations.length})</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {subtopic.citations.map((cit) => (
                    <button
                      key={cit.id}
                      onClick={() => onSelectCitation(cit)}
                      className="inline-flex items-center rounded-lg bg-[#1C1C1F] px-3 py-1.5 text-xs text-[#EAEAE6] border border-[#2E2E34] hover:border-[#F59E0B] hover:text-[#F59E0B] transition-colors"
                    >
                      <span className="font-semibold mr-1.5">{cit.term}:</span>
                      <span className="text-[#A1A1AA] truncate max-w-[200px]">{cit.explanation}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Floating Slide Deck Controls Bar */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 bg-[#1C1C1F]/75 backdrop-blur-md p-2.5 sm:p-4 rounded-xl sm:rounded-2xl border border-[#2E2E34]/70 shadow-xl">
            {onPrevSubtopic ? (
              <button
                onClick={onPrevSubtopic}
                className="inline-flex items-center space-x-1 sm:space-x-2 rounded-xl bg-[#141416]/60 backdrop-blur-sm px-3 sm:px-5 py-2.5 sm:py-3 text-xs font-bold text-white border border-[#2E2E34]/70 hover:border-[#EAEAE6] hover:bg-[#2E2E34]/50 transition-all shadow-md shrink-0"
              >
                <ChevronLeft className="w-4 h-4 text-[#EAEAE6] shrink-0" />
                <span className="hidden xs:inline">Prev</span>
                <span className="hidden sm:inline">Slide</span>
              </button>
            ) : <div />}

            <div className="text-center font-mono text-[11px] sm:text-xs text-[#EAEAE6] font-bold bg-[#EAEAE6]/10 backdrop-blur-sm px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-[#EAEAE6]/30 shrink-0">
              {currentIndex} / {totalSubtopics}
            </div>

            {onNextSubtopic ? (
              <button
                onClick={onNextSubtopic}
                className="inline-flex items-center space-x-1 sm:space-x-2 rounded-xl bg-gradient-to-r from-[#EAEAE6] to-[#10B981] px-3 sm:px-5 py-2.5 sm:py-3 text-xs font-bold text-[#141416] hover:opacity-90 transition-all shadow-xl shrink-0"
              >
                <span className="hidden xs:inline">Next</span>
                <span className="hidden sm:inline">Slide</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            ) : <div />}
          </div>
        </div>
      ) : (

        /* RENDER MODE 2: CONTINUOUS DOCUMENT PAGE VIEW */
        <div className="space-y-4 sm:space-y-6 w-full min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#2E2E34] pb-4 sm:pb-6 gap-3 sm:gap-4">
            <div>
              <div className="flex items-center space-x-2 text-xs font-mono text-[#A1A1AA] uppercase tracking-wider">
                <span>Level 5 Subtopic</span>
                <span>•</span>
                <span className="text-[#EAEAE6]">Index #{subtopic.order}</span>
              </div>
              <h1 className="mt-1 text-xl sm:text-2xl md:text-3xl font-extrabold text-white tracking-tight break-words">
                {subtopic.title}
              </h1>
            </div>

            <button
              onClick={onToggleComplete}
              className={`inline-flex items-center space-x-2 rounded-xl px-3 sm:px-4 py-2 sm:py-2.5 text-xs font-semibold shadow-md transition-all self-start sm:self-auto shrink-0 ${
                isCompleted
                  ? "bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40"
                  : "bg-[#1C1C1F]/70 backdrop-blur-md text-[#EAEAE6] border border-[#2E2E34]/70 hover:border-[#EAEAE6] hover:text-white"
              }`}
            >
              {isCompleted ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
                  <span>Completed</span>
                </>
              ) : (
                <>
                  <Circle className="w-4 h-4 text-[#A1A1AA]" />
                  <span>Mark as Complete</span>
                </>
              )}
            </button>
          </div>

          {/* Document Smart Markdown Content (Rendered on White Paper Sheet) */}
          <div className="bg-white rounded-xl sm:rounded-2xl p-4 sm:p-8 md:p-10 text-black shadow-xl border border-slate-200 visual-word-sheet overflow-x-auto break-words w-full">
            <ReactMarkdown 
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw]}
              urlTransform={safeUrlTransform}
              components={slideMarkdownComponents}
            >
              {subtopic?.contentMarkdown || ""}
            </ReactMarkdown>
          </div>

          {subtopic.codeSnippet && (
            <div className="mt-8">
              <SandpackPlayground snippet={subtopic.codeSnippet} />
            </div>
          )}

          {subtopic.images && subtopic.images.length > 0 && (
            <div className="mt-8 space-y-4">
              <h4 className="text-sm font-semibold text-white uppercase tracking-wider font-mono">
                Architectural Graphics & Mockups
              </h4>
              {subtopic.images.map((img) => (
                <ImageLightbox key={img.id} image={img} />
              ))}
            </div>
          )}

          {subtopic.citations && subtopic.citations.length > 0 && (
            <div className="mt-10 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/5 p-4">
              <div className="flex items-center space-x-2 text-xs font-bold text-[#F59E0B] uppercase tracking-wider font-mono mb-2">
                <BookOpen className="w-4 h-4" />
                <span>Extracted Technical Citations ({subtopic.citations.length})</span>
              </div>
              <div className="flex flex-[#A1A1AA] gap-2">
                {subtopic.citations.map((cit) => (
                  <button
                    key={cit.id}
                    onClick={() => onSelectCitation(cit)}
                    className="inline-flex items-center rounded-lg bg-[#1C1C1F] px-3 py-1.5 text-xs text-[#EAEAE6] border border-[#2E2E34] hover:border-[#F59E0B] hover:text-[#F59E0B] transition-colors"
                  >
                    <span className="font-semibold mr-1.5">{cit.term}:</span>
                    <span className="text-[#A1A1AA] truncate max-w-[200px]">{cit.explanation}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
