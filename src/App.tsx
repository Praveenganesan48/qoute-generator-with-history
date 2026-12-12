/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowDown, Check, Copy, LogOut, Menu, RefreshCw, X } from 'lucide-react';
import WelcomeLogin, { type AuthSessionState } from './components/WelcomeLogin';

interface QuoteEntry {
  id: number;
  quote: string;
  author: string;
  fetched_at: string;
}

interface QuoteApiResponse extends QuoteEntry {
  duplicate?: boolean;
  error?: string;
}

interface HistoryApiResponse {
  quotes: QuoteEntry[];
  error?: string;
}

const BACKDROP_IMAGE = '/src/assets/images/botanical_floral_backdrop_1797052545446.jpg';
const FALLBACK_QUOTE_ERROR = 'Unable to fetch a new quote right now. Please try again in a moment.';

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export default function App() {
  const [session, setSession] = useState<AuthSessionState | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState<boolean>(true);
  const [currentQuote, setCurrentQuote] = useState<QuoteEntry | null>(null);
  const [history, setHistory] = useState<QuoteEntry[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(true);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [backdropFailed, setBackdropFailed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/session', {
          headers: { Accept: 'application/json' },
        });
        const data = (await res.json()) as AuthSessionState;
        if (active) {
          setSession(res.ok && data.authenticated ? data : { authenticated: false });
        }
      } catch {
        if (active) {
          setSession({ authenticated: false });
        }
      } finally {
        if (active) {
          setIsCheckingSession(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadHistory = useCallback(async (seedStageIfEmpty: boolean = false) => {
    try {
      setHistoryError(null);
      const res = await fetch('/api/history', {
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json()) as HistoryApiResponse;

      if (!res.ok) {
        throw new Error(data.error || 'Unable to load quote history right now.');
      }

      const items = Array.isArray(data.quotes) ? data.quotes.slice(0, 10) : [];
      setHistory(items);

      if (seedStageIfEmpty && items.length > 0) {
        setCurrentQuote((prev) => prev ?? items[0]);
      }
      return items;
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to load quote history right now.';
      setHistoryError(message);
      return [];
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  const handleGenerateQuote = useCallback(async () => {
    if (isGenerating) {
      return;
    }

    setIsGenerating(true);
    setQuoteError(null);
    setDuplicateNotice(false);
    setCopied(false);

    try {
      const res = await fetch('/api/quote', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });

      const data = (await res.json()) as QuoteApiResponse;
      if (!res.ok || !data.quote || !data.author) {
        throw new Error(data.error || FALLBACK_QUOTE_ERROR);
      }

      setCurrentQuote({
        id: data.id,
        quote: data.quote,
        author: data.author,
        fetched_at: data.fetched_at,
      });

      if (data.duplicate) {
        setDuplicateNotice(true);
      }

      await loadHistory(false);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : FALLBACK_QUOTE_ERROR;
      setQuoteError(message);
    } finally {
      setIsGenerating(false);
    }
  }, [isGenerating, loadHistory]);

  useEffect(() => {
    if (!session?.authenticated) {
      return;
    }
    let active = true;
    setIsLoadingHistory(true);
    (async () => {
      const existing = await loadHistory(true);
      if (active && existing.length === 0) {
        await handleGenerateQuote();
      }
    })();
    return () => {
      active = false;
    };
    // Hydrate archive whenever a valid session starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.authenticated]);

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
    } finally {
      setSession({ authenticated: false });
      setQuoteError(null);
      setDuplicateNotice(false);
    }
  };

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleHeroGenerate = () => {
    scrollToSection('generator');
    void handleGenerateQuote();
  };

  const handleCopyQuote = async () => {
    if (!currentQuote) {
      return;
    }
    const formatted = `"${currentQuote.quote}" — ${currentQuote.author}`;
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSelectHistoryQuote = (item: QuoteEntry) => {
    setCurrentQuote(item);
    setQuoteError(null);
    setDuplicateNotice(false);
    setCopied(false);
    scrollToSection('generator');
  };

  const readerLabel =
    session?.mode === 'email' && session.user
      ? `${session.user.firstName} ${session.user.lastName}`
      : 'Guest';

  return (
    <div className="relative min-h-screen bg-[#080A10] text-[#F5F5F5] font-sans-ui">
      {/* Continuous Botanical Background Layer shared across Welcome & Main Archive */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true">
        {!backdropFailed ? (
          <img
            src={BACKDROP_IMAGE}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBackdropFailed(true)}
            className="h-full w-full object-cover object-center opacity-55 scale-[1.02]"
          />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_18%_22%,rgba(21,88,201,0.28),transparent_48%),radial-gradient(circle_at_82%_75%,rgba(113,57,184,0.28),transparent_52%)]" />
        )}
        <div
          className={`absolute inset-0 ${
            !session?.authenticated
              ? 'bg-[radial-gradient(ellipse_at_center,rgba(8,10,16,0.68)_0%,rgba(8,10,16,0.82)_58%,rgba(8,10,16,0.92)_100%)]'
              : 'bg-[radial-gradient(ellipse_at_center,rgba(5,6,9,0.72)_0%,rgba(5,6,9,0.84)_58%,rgba(5,6,9,0.94)_100%)]'
          }`}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#050609]/85 via-transparent to-[#050609]/92" />
      </div>

      {isCheckingSession ? (
        <div className="relative z-10 flex min-h-screen items-center justify-center px-6">
          <p className="font-mono-label text-xs tracking-[0.18em] uppercase text-[#A9B8E8]">
            Opening THE QUOTE ARCHIVE...
          </p>
        </div>
      ) : !session?.authenticated ? (
        <WelcomeLogin onAuthenticated={(nextSession) => setSession(nextSession)} />
      ) : (
        <div className="relative z-10 flex min-h-screen flex-col">
          {/* Top Navigation Bar */}
          <header className="sticky top-0 z-30 border-b border-[#A9B8E8]/15 bg-[#050609]/82 backdrop-blur-md">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6 lg:px-8">
              <a
                href="#home"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('home');
                }}
                className="text-sm sm:text-base font-semibold tracking-[0.14em] uppercase text-[#F5F5F5] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D4FF24]"
              >
                THE QUOTE <span className="text-[#A9B8E8]">ARCHIVE</span>
              </a>

              <nav
                aria-label="Primary navigation"
                className="hidden md:flex items-center gap-7 text-xs font-medium tracking-[0.14em] uppercase text-[#A9B8E8]"
              >
                <a
                  href="#home"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('home');
                  }}
                  className="py-1 border-b border-transparent hover:border-[#D4FF24] hover:text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
                >
                  HOME
                </a>
                <a
                  href="#generator"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('generator');
                  }}
                  className="py-1 border-b border-transparent hover:border-[#D4FF24] hover:text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
                >
                  QUOTE GENERATOR
                </a>
                <a
                  href="#history"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('history');
                  }}
                  className="py-1 border-b border-transparent hover:border-[#D4FF24] hover:text-[#F5F5F5] transition-colors whitespace-nowrap shrink-0"
                >
                  QUOTE HISTORY
                </a>
              </nav>

              <div className="flex items-center gap-4 shrink-0">
                <div className="hidden lg:flex items-center gap-3 text-xs text-[#A9B8E8] whitespace-nowrap">
                  <span className="max-w-[140px] truncate">{readerLabel}</span>
                  <span aria-hidden="true" className="text-[#1558C9]">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1.5 text-xs text-[#A9B8E8] hover:text-[#F5F5F5] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleHeroGenerate}
                  className="hidden sm:inline-flex items-center justify-center bg-[#D4FF24] px-4 py-2 text-xs font-semibold tracking-[0.08em] uppercase text-[#050609] transition-colors hover:bg-[#e1ff57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4FF24] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Generate Quote
                </button>
                <button
                  type="button"
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="inline-flex h-11 w-11 items-center justify-center border border-[#A9B8E8]/25 text-[#F5F5F5] md:hidden hover:border-[#D4FF24] transition-colors cursor-pointer"
                >
                  {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {mobileMenuOpen && (
              <div className="border-t border-[#A9B8E8]/15 bg-[#050609]/95 px-6 py-5 md:hidden">
                <nav aria-label="Mobile navigation" className="flex flex-col gap-3">
                  <p className="font-mono-label pb-2 text-xs text-[#A9B8E8] border-b border-[#A9B8E8]/15">
                    Signed in as {readerLabel}
                  </p>
                  <a
                    href="#home"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('home');
                    }}
                    className="py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#A9B8E8] hover:text-[#F5F5F5]"
                  >
                    HOME
                  </a>
                  <a
                    href="#generator"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('generator');
                    }}
                    className="py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#A9B8E8] hover:text-[#F5F5F5]"
                  >
                    QUOTE GENERATOR
                  </a>
                  <a
                    href="#history"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('history');
                    }}
                    className="py-2 text-xs font-medium tracking-[0.16em] uppercase text-[#A9B8E8] hover:text-[#F5F5F5]"
                  >
                    QUOTE HISTORY
                  </a>
                  <button
                    type="button"
                    onClick={handleHeroGenerate}
                    className="mt-2 inline-flex h-11 items-center justify-center bg-[#D4FF24] px-5 text-xs font-semibold tracking-[0.1em] uppercase text-[#050609] cursor-pointer"
                  >
                    GENERATE A QUOTE
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex h-11 items-center justify-center border border-[#A9B8E8]/30 px-5 text-xs font-medium tracking-[0.1em] uppercase text-[#A9B8E8] hover:text-[#F5F5F5] cursor-pointer"
                  >
                    Sign Out
                  </button>
                </nav>
              </div>
            )}
          </header>

          <main className="flex-1">
            {/* Hero Section */}
            <section id="home" className="mx-auto max-w-6xl px-6 pt-16 pb-20 lg:px-8 lg:pt-28 lg:pb-28">
              <div className="max-w-4xl">
                <p className="font-mono-label text-xs tracking-[0.2em] uppercase text-[#A9B8E8]">
                  Quote Generator <span aria-hidden="true">·</span> Editorial Archive
                </p>

                <h1 className="headline-balance mt-5 text-4xl font-bold tracking-[-0.025em] text-[#F5F5F5] sm:text-6xl lg:text-[4.25rem] lg:leading-[1.06]">
                  WORDS THAT INSPIRE.{' '}
                  <span className="text-[#A9B8E8]">IDEAS THAT LAST.</span>
                </h1>

                <p className="mt-6 max-w-2xl text-base leading-[1.7] text-[#A9B8E8] sm:text-lg">
                  Discover singular perspectives from writers, philosophers, and thinkers,
                  automatically preserved in a persistent personal archive so every memorable
                  thought remains within reach.
                </p>

                <div className="mt-10 flex flex-wrap items-center gap-6">
                  <button
                    type="button"
                    onClick={handleHeroGenerate}
                    className="inline-flex min-h-[48px] items-center gap-3 bg-[#D4FF24] px-7 py-3.5 text-xs font-semibold tracking-[0.12em] uppercase text-[#050609] transition-colors duration-150 hover:bg-[#e1ff57] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4FF24] whitespace-nowrap cursor-pointer"
                  >
                    GENERATE A QUOTE
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <a
                    href="#history"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('history');
                    }}
                    className="inline-flex min-h-[44px] items-center border-b border-[#A9B8E8]/35 pb-1 text-xs font-medium tracking-[0.14em] uppercase text-[#A9B8E8] transition-colors hover:border-[#D4FF24] hover:text-[#F5F5F5] whitespace-nowrap"
                  >
                    Browse Saved History
                  </a>
                </div>
              </div>
            </section>

            {/* Quote Generator Section */}
            <section
              id="generator"
              aria-labelledby="generator-heading"
              className="mx-auto max-w-6xl px-6 py-12 lg:px-8 lg:py-16"
            >
              <div className="border-y border-[#A9B8E8]/22 bg-[#050609]/60 px-6 py-12 sm:px-10 sm:py-16 lg:px-14">
                <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#A9B8E8]/15 pb-5">
                  <h2
                    id="generator-heading"
                    className="text-sm font-medium tracking-[0.12em] uppercase text-[#A9B8E8]"
                  >
                    01. Quote Generator
                  </h2>

                  {currentQuote && (
                    <p className="font-mono-label text-xs text-[#A9B8E8]">
                      <span>Entry #{String(currentQuote.id).padStart(2, '0')}</span>
                      <span aria-hidden="true" className="mx-2 text-[#1558C9]">
                        ·
                      </span>
                      <span>{formatTimestamp(currentQuote.fetched_at)}</span>
                    </p>
                  )}
                </div>

                {quoteError && (
                  <div
                    role="alert"
                    className="mt-8 flex items-start gap-3 border border-[#7139B8]/60 bg-[#7139B8]/15 px-5 py-4 text-sm text-[#F5F5F5]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4FF24]" aria-hidden="true" />
                    <div>
                      <span className="font-medium text-[#F5F5F5]">Notice: </span>
                      <span className="text-[#A9B8E8]">{quoteError}</span>
                    </div>
                  </div>
                )}

                <div className="mt-10">
                  <span
                    aria-hidden="true"
                    className="font-editorial block text-6xl leading-none text-[#1558C9] select-none"
                  >
                    &ldquo;
                  </span>

                  {currentQuote ? (
                    <figure className="mt-3">
                      <blockquote
                        className={`font-editorial text-2xl leading-[1.42] text-[#F5F5F5] transition-opacity duration-200 sm:text-3xl lg:text-[2.45rem] lg:leading-[1.34] ${
                          isGenerating ? 'opacity-60' : 'opacity-100'
                        }`}
                      >
                        {currentQuote.quote}
                      </blockquote>

                      <figcaption className="mt-8 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-3 text-sm sm:text-base">
                          <span className="text-[#1558C9]" aria-hidden="true">
                            &mdash;
                          </span>
                          <span className="font-medium tracking-wide text-[#F5F5F5]">
                            {currentQuote.author}
                          </span>
                          {duplicateNotice && (
                            <span className="font-mono-label text-xs text-[#A9B8E8]">
                              <span aria-hidden="true" className="mx-1 text-[#7139B8]">
                                ·
                              </span>
                              Already saved in history (duplicate skipped)
                            </span>
                          )}
                        </div>
                      </figcaption>
                    </figure>
                  ) : (
                    <div className="py-8">
                      <p className="font-editorial text-2xl italic text-[#A9B8E8]">
                        {isGenerating
                          ? 'Retrieving a quote from the archive...'
                          : 'Select Generate New Quote to retrieve your first inspiring quote.'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-[#A9B8E8]/15 pt-8">
                  <button
                    type="button"
                    onClick={() => void handleGenerateQuote()}
                    disabled={isGenerating}
                    className="inline-flex min-h-[46px] items-center gap-2.5 bg-[#D4FF24] px-6 py-3 text-xs font-semibold tracking-[0.1em] uppercase text-[#050609] transition-colors duration-150 hover:bg-[#e1ff57] disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4FF24] whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${isGenerating ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {isGenerating ? 'Fetching Quote...' : 'Generate New Quote'}
                  </button>

                  {currentQuote && (
                    <button
                      type="button"
                      onClick={() => void handleCopyQuote()}
                      className="inline-flex min-h-[46px] items-center gap-2 border border-[#A9B8E8]/30 px-5 py-3 text-xs font-medium tracking-[0.1em] uppercase text-[#F5F5F5] transition-colors duration-150 hover:border-[#1558C9] hover:text-[#A9B8E8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4FF24] whitespace-nowrap cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="h-4 w-4 text-[#D4FF24]" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 text-[#A9B8E8]" aria-hidden="true" />
                          Copy Quote
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Quote History Section */}
            <section
              id="history"
              aria-labelledby="history-heading"
              className="mx-auto max-w-6xl px-6 py-16 pb-24 lg:px-8 lg:py-24"
            >
              <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
                <div>
                  <p className="font-mono-label text-xs tracking-[0.18em] uppercase text-[#A9B8E8]">
                    Persistent Archive
                  </p>
                  <h2
                    id="history-heading"
                    className="mt-2 text-2xl font-semibold tracking-tight text-[#F5F5F5] sm:text-3xl"
                  >
                    02. Quote History
                  </h2>
                </div>

                <p className="font-mono-label text-xs text-[#A9B8E8]">
                  <span>Latest {history.length} of 10 max</span>
                  <span aria-hidden="true" className="mx-2 text-[#1558C9]">
                    ·
                  </span>
                  <span>Newest first</span>
                </p>
              </div>

              {historyError && (
                <div
                  role="alert"
                  className="mb-6 flex items-center gap-3 border border-[#7139B8]/60 bg-[#7139B8]/15 px-5 py-4 text-sm text-[#F5F5F5]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#D4FF24]" aria-hidden="true" />
                  <span>{historyError}</span>
                </div>
              )}

              {isLoadingHistory ? (
                <div className="border-y border-[#A9B8E8]/20 py-12 text-sm text-[#A9B8E8]">
                  Loading archived quotes...
                </div>
              ) : history.length === 0 ? (
                <div className="border-y border-[#A9B8E8]/20 py-12 text-sm text-[#A9B8E8]">
                  No quotes have been archived yet. Generate a quote above to record your first entry.
                </div>
              ) : (
                <ol className="divide-y divide-[#A9B8E8]/15 border-y border-[#A9B8E8]/22 bg-[#050609]/45">
                  {history.map((item, idx) => {
                    const isActive = currentQuote?.id === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectHistoryQuote(item)}
                          className="group flex w-full flex-col gap-3 px-4 py-6 text-left transition-colors duration-150 hover:bg-[#1558C9]/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#D4FF24] sm:flex-row sm:items-baseline sm:gap-8 sm:px-6 cursor-pointer"
                        >
                          <span className="font-mono-label w-10 shrink-0 text-xs text-[#A9B8E8] group-hover:text-[#D4FF24]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`font-editorial text-lg leading-relaxed sm:text-xl ${
                                isActive ? 'text-[#D4FF24]' : 'text-[#F5F5F5]'
                              }`}
                            >
                              &ldquo;{item.quote}&rdquo;
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-label text-xs text-[#A9B8E8]">
                              <span className="font-sans-ui font-medium text-[#F5F5F5]/90">
                                {item.author}
                              </span>
                              <span aria-hidden="true" className="text-[#1558C9]">
                                ·
                              </span>
                              <span>{formatTimestamp(item.fetched_at)}</span>
                              {isActive && (
                                <>
                                  <span aria-hidden="true" className="text-[#7139B8]">
                                    ·
                                  </span>
                                  <span className="text-[#D4FF24]">Currently displayed</span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </main>

          {/* Footer */}
          <footer className="border-t border-[#A9B8E8]/20 bg-[#050609]/65">
            <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 lg:px-8">
              <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
                <div>
                  <p className="text-base font-semibold tracking-[0.14em] uppercase text-[#F5F5F5]">
                    THE QUOTE <span className="text-[#A9B8E8]">ARCHIVE</span>
                  </p>
                  <p className="mt-1 text-xs text-[#A9B8E8]">
                    Editorial Quote Generator &amp; Persistent History
                  </p>
                </div>

                <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-6 text-xs font-medium tracking-[0.14em] uppercase text-[#A9B8E8]">
                  <a
                    href="#home"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('home');
                    }}
                    className="hover:text-[#D4FF24] transition-colors whitespace-nowrap"
                  >
                    Home
                  </a>
                  <a
                    href="#generator"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('generator');
                    }}
                    className="hover:text-[#D4FF24] transition-colors whitespace-nowrap"
                  >
                    Quote Generator
                  </a>
                  <a
                    href="#history"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('history');
                    }}
                    className="hover:text-[#D4FF24] transition-colors whitespace-nowrap"
                  >
                    Quote History
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="hover:text-[#D4FF24] transition-colors whitespace-nowrap uppercase cursor-pointer"
                  >
                    Sign Out
                  </button>
                  <a
                    href="/api/export/quote-archive.zip"
                    download="quote-archive.zip"
                    className="hover:text-[#D4FF24] transition-colors whitespace-nowrap"
                  >
                    Download ZIP
                  </a>
                </nav>
              </div>

              <div className="border-t border-[#A9B8E8]/12 pt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-[#A9B8E8]/80">
                <p>&copy; {new Date().getFullYear()} The Quote Archive. All rights reserved.</p>
                <p className="font-mono-label">Words That Inspire. Ideas That Last.</p>
              </div>
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}
