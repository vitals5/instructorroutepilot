import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Maximize2,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react';
import { GALLERY_TABS, type GalleryTabConfig, type ScreenshotMediaItem } from './landingData';

interface PictureScreenshotProps {
  item: ScreenshotMediaItem;
  className?: string;
  eager?: boolean;
  priority?: boolean;
}

export const PictureScreenshot: React.FC<PictureScreenshotProps> = ({
  item,
  className = '',
  eager = false,
  priority = false,
}) => (
  <picture>
    <source srcSet={item.webp} type="image/webp" />
    <img
      src={item.png}
      alt={item.alt}
      width={item.width}
      height={item.height}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      className={className}
      draggable={false}
    />
  </picture>
);

interface DeviceFrameProps {
  item: ScreenshotMediaItem;
  onZoom: (item: ScreenshotMediaItem) => void;
  eager?: boolean;
  priority?: boolean;
  className?: string;
}

/**
 * Renders a desktop browser mockup frame with zoom button for lightbox preview.
 */
export const DesktopFrame: React.FC<DeviceFrameProps> = ({
  item,
  onZoom,
  eager = false,
  priority = false,
  className = '',
}) => (
  <div
    className={`group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl transition hover:border-teal-400/70 dark:border-slate-700/90 dark:bg-slate-900 ${className}`}
  >
    <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100/90 px-3.5 py-2 dark:border-slate-700/80 dark:bg-slate-800/95">
      <div className="flex items-center gap-1.5" aria-hidden="true">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400/90" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400/90" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/90" />
      </div>
      <div className="mx-3 flex max-w-xs flex-1 items-center justify-center gap-1.5 rounded-md bg-white/90 px-2.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200/70 dark:bg-slate-900/90 dark:text-slate-300 dark:ring-slate-700">
        <Lock className="h-2.5 w-2.5 text-emerald-600 dark:text-[#40E0D0]" />
        <span className="truncate">fahrschulen-routepilot.vs-net.uk</span>
      </div>
      <span className="hidden rounded-full bg-[#1E3A5F]/10 px-2 py-0.5 text-[10px] font-semibold text-[#1E3A5F] sm:inline-block dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
        {item.badge}
      </span>
    </div>

    <button
      type="button"
      onClick={() => onZoom(item)}
      aria-label={`${item.title} vergrößert anzeigen`}
      className="relative block w-full overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#40E0D0]"
    >
      <PictureScreenshot
        item={item}
        eager={eager}
        priority={priority}
        className="block h-auto w-full object-cover transition duration-300 group-hover:scale-[1.01]"
      />
      <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-3 py-1.5 text-[11px] font-semibold text-white opacity-90 shadow-md backdrop-blur-xs transition group-hover:bg-[#1E3A5F] group-hover:opacity-100">
        <Maximize2 className="h-3.5 w-3.5 text-[#40E0D0]" />
        <span>Vergrößern</span>
      </span>
    </button>
  </div>
);

/**
 * Renders a smartphone mockup frame with notch/home pill and click-to-zoom trigger.
 */
export const MobileFrame: React.FC<DeviceFrameProps> = ({
  item,
  onZoom,
  eager = false,
  className = '',
}) => (
  <div
    className={`group relative overflow-hidden rounded-[2rem] border-[5px] border-slate-900 bg-slate-900 p-1.5 shadow-2xl ring-1 ring-slate-900/15 dark:border-slate-700 dark:bg-slate-800 dark:ring-white/10 ${className}`}
  >
    <div
      className="mx-auto mb-1.5 flex h-3.5 w-20 items-center justify-center rounded-full bg-slate-800 dark:bg-slate-900"
      aria-hidden="true"
    >
      <span className="h-1 w-8 rounded-full bg-slate-600" />
    </div>
    <button
      type="button"
      onClick={() => onZoom(item)}
      aria-label={`${item.title} vergrößert anzeigen`}
      className="relative block w-full overflow-hidden rounded-[1.45rem] bg-white text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#40E0D0]"
    >
      <PictureScreenshot
        item={item}
        eager={eager}
        className="block h-auto w-full object-cover transition duration-300 group-hover:scale-[1.015]"
      />
      <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[10px] font-semibold text-white shadow-sm backdrop-blur-xs">
        <Maximize2 className="h-3 w-3 text-[#40E0D0]" />
        <span className="sr-only">Vergrößern</span>
      </span>
    </button>
  </div>
);

interface ScreenshotLightboxProps {
  item: ScreenshotMediaItem | null;
  items: ScreenshotMediaItem[];
  onSelect: (item: ScreenshotMediaItem) => void;
  onClose: () => void;
}

export const ScreenshotLightbox: React.FC<ScreenshotLightboxProps> = ({
  item,
  items,
  onSelect,
  onClose,
}) => {
  useEffect(() => {
    if (!item || typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (items.length <= 1) return;
      const idx = items.findIndex((entry) => entry.id === item.id);
      if (idx < 0) return;
      if (e.key === 'ArrowRight') {
        onSelect(items[(idx + 1) % items.length]);
      } else if (e.key === 'ArrowLeft') {
        onSelect(items[(idx - 1 + items.length) % items.length]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, items, onSelect, onClose]);

  if (!item) return null;

  const idx = items.findIndex((entry) => entry.id === item.id);
  const prevItem = items.length > 1 ? items[(idx - 1 + items.length) % items.length] : null;
  const nextItem = items.length > 1 ? items[(idx + 1) % items.length] : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#40E0D0]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#40E0D0]">
                {item.badge}
              </span>
              <h3 className="truncate text-sm font-bold text-white sm:text-base">{item.title}</h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-300">{item.caption}</p>
          </div>

          <div className="flex items-center gap-2">
            {prevItem && (
              <button
                type="button"
                onClick={() => onSelect(prevItem)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
                aria-label="Vorherige Ansicht"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {nextItem && (
              <button
                type="button"
                onClick={() => onSelect(nextItem)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
                aria-label="Nächste Ansicht"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
              aria-label="Vorschau schließen"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-950/80 p-3 sm:p-5">
          <PictureScreenshot
            item={item}
            eager
            className={`max-h-[76vh] w-auto rounded-xl border border-slate-700 object-contain shadow-xl ${
              item.device === 'mobile' ? 'max-w-xs sm:max-w-sm' : 'max-w-full'
            }`}
          />
        </div>
      </div>
    </div>
  );
};

interface ScreenshotGalleryProps {
  onOpenLightbox: (item: ScreenshotMediaItem) => void;
}

export const ScreenshotGallery: React.FC<ScreenshotGalleryProps> = ({ onOpenLightbox }) => {
  const [activeTabId, setActiveTabId] = useState<GalleryTabConfig['id']>('calendar-map');
  const [subViewIndex, setSubViewIndex] = useState(0);

  const activeTab =
    GALLERY_TABS.find((t) => t.id === activeTabId) ?? GALLERY_TABS[0];

  const handleSelectTab = (id: GalleryTabConfig['id']) => {
    setActiveTabId(id);
    setSubViewIndex(0);
  };

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Ansichten von Fahrschulen RoutePilot"
        className="flex flex-wrap justify-center gap-2"
      >
        {GALLERY_TABS.map((tab) => {
          const active = tab.id === activeTab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition sm:text-sm ${
                active
                  ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-md dark:border-[#40E0D0] dark:bg-[#40E0D0] dark:text-slate-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-teal-400/70 hover:text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:border-[#40E0D0]/60 dark:hover:text-white'
              }`}
            >
              {tab.id === 'mobile' ? (
                <Smartphone className="h-4 w-4 shrink-0" />
              ) : (
                <Monitor className="h-4 w-4 shrink-0" />
              )}
              <span>{tab.tabLabel}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-lg backdrop-blur-xs sm:p-8 dark:border-slate-800 dark:bg-[#0d1f36]/90">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-xs font-semibold text-teal-800 dark:text-[#40E0D0]">
              Echte Praxisansicht (Musterdaten)
            </span>
            <h3 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              {activeTab.headline}
            </h3>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {activeTab.description}
            </p>

            <ul className="space-y-2.5 pt-1 text-xs sm:text-sm">
              {activeTab.highlights.map((point) => (
                <li
                  key={point}
                  className="flex items-start gap-2.5 text-slate-700 dark:text-slate-200"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-[#40E0D0]" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>

            {activeTab.layout === 'desktop-switchable' && activeTab.items.length > 1 && (
              <div className="space-y-2 pt-2">
                <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Detailansicht wählen
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeTab.items.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSubViewIndex(idx)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        subViewIndex === idx
                          ? 'border-teal-600 bg-teal-50 text-teal-900 dark:border-[#40E0D0] dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tipp: Klicken Sie auf eine Ansicht für die vergrößerte Detail-Vorschau.
            </p>
          </div>

          <div className="lg:col-span-8">
            {activeTab.layout === 'mobile-dual' ? (
              <div className="grid grid-cols-1 justify-items-center gap-6 sm:grid-cols-2">
                {activeTab.items.map((item) => (
                  <div key={item.id} className="flex w-full max-w-[270px] flex-col items-center">
                    <MobileFrame item={item} onZoom={onOpenLightbox} className="w-full" />
                    <div className="mt-3 text-center">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {item.title}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                        {item.caption}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div>
                <DesktopFrame
                  item={activeTab.items[subViewIndex] ?? activeTab.items[0]}
                  onZoom={onOpenLightbox}
                />
                <p className="mt-2.5 text-center text-xs text-slate-500 dark:text-slate-400">
                  {(activeTab.items[subViewIndex] ?? activeTab.items[0]).caption}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
