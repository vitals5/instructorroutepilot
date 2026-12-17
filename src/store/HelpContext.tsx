import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type {
  HelpCategoryId,
  HelpDeepLink,
  HelpRole,
} from '../help/manualTypes';

export interface OpenHelpOptions {
  category?: HelpCategoryId | 'all';
  query?: string;
  entryId?: string | null;
  roleFilter?: HelpRole | 'all';
}

interface HelpContextValue {
  currentRole: HelpRole;
  drawerOpen: boolean;
  query: string;
  setQuery: (q: string) => void;
  categoryFilter: HelpCategoryId | 'all';
  setCategoryFilter: (cat: HelpCategoryId | 'all') => void;
  roleFilter: HelpRole | 'all';
  setRoleFilter: (role: HelpRole | 'all') => void;
  activeEntryId: string | null;
  setActiveEntryId: (id: string | null) => void;
  focusSignal: number;
  openQuickHelp: (opts?: OpenHelpOptions) => void;
  closeQuickHelp: () => void;
  openFullManual: (opts?: OpenHelpOptions) => void;
  navigateToDeepLink: (deepLink: HelpDeepLink) => void;
  canNavigateTo: (deepLink?: HelpDeepLink) => boolean;
}

const HelpContext = createContext<HelpContextValue | null>(null);

interface HelpProviderProps {
  currentRole: HelpRole;
  onNavigate: (deepLink: HelpDeepLink) => void;
  onOpenFullManual: () => void;
  onSearchShortcut?: () => void;
  children: React.ReactNode;
}

export const HelpProvider: React.FC<HelpProviderProps> = ({
  currentRole,
  onNavigate,
  onOpenFullManual,
  onSearchShortcut,
  children,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<HelpCategoryId | 'all'>('all');
  const [roleFilter, setRoleFilter] = useState<HelpRole | 'all'>(currentRole);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);

  useEffect(() => {
    setRoleFilter(currentRole);
  }, [currentRole]);

  const openQuickHelp = useCallback(
    (opts?: OpenHelpOptions) => {
      if (opts?.category !== undefined) {
        setCategoryFilter(opts.category);
      } else if (!opts) {
        setCategoryFilter('all');
      }
      if (opts?.query !== undefined) {
        setQuery(opts.query);
      }
      if (opts?.entryId !== undefined) {
        setActiveEntryId(opts.entryId);
      } else {
        setActiveEntryId(null);
      }
      if (opts?.roleFilter !== undefined) {
        setRoleFilter(opts.roleFilter);
      }
      setDrawerOpen(true);
      setFocusSignal((prev) => prev + 1);
    },
    [],
  );

  const closeQuickHelp = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  const openFullManual = useCallback(
    (opts?: OpenHelpOptions) => {
      if (opts?.category !== undefined) {
        setCategoryFilter(opts.category);
      }
      if (opts?.query !== undefined) {
        setQuery(opts.query);
      }
      if (opts?.entryId !== undefined) {
        setActiveEntryId(opts.entryId);
      }
      if (opts?.roleFilter !== undefined) {
        setRoleFilter(opts.roleFilter);
      }
      setDrawerOpen(false);
      onOpenFullManual();
    },
    [onOpenFullManual],
  );

  const canNavigateTo = useCallback(
    (deepLink?: HelpDeepLink): boolean => {
      return Boolean(deepLink && deepLink.role === currentRole);
    },
    [currentRole],
  );

  const navigateToDeepLink = useCallback(
    (deepLink: HelpDeepLink) => {
      if (deepLink.role !== currentRole) return;
      setDrawerOpen(false);
      onNavigate(deepLink);
    },
    [currentRole, onNavigate],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (onSearchShortcut) {
          onSearchShortcut();
        } else {
          openQuickHelp();
        }
        return;
      }

      if (e.key === 'Escape' && drawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeQuickHelp();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [drawerOpen, openQuickHelp, closeQuickHelp, onSearchShortcut]);

  return (
    <HelpContext.Provider
      value={{
        currentRole,
        drawerOpen,
        query,
        setQuery,
        categoryFilter,
        setCategoryFilter,
        roleFilter,
        setRoleFilter,
        activeEntryId,
        setActiveEntryId,
        focusSignal,
        openQuickHelp,
        closeQuickHelp,
        openFullManual,
        navigateToDeepLink,
        canNavigateTo,
      }}
    >
      {children}
    </HelpContext.Provider>
  );
};

export function useHelp(): HelpContextValue {
  const ctx = useContext(HelpContext);
  if (!ctx) {
    throw new Error('useHelp muss innerhalb eines HelpProvider verwendet werden.');
  }
  return ctx;
}
