import React, { useState } from 'react';

export interface AuthSessionState {
  authenticated: boolean;
  mode?: 'email' | 'guest';
  user?: {
    firstName: string;
    lastName: string;
    email: string | null;
  };
}

interface WelcomeLoginProps {
  onAuthenticated: (session: AuthSessionState) => void;
}

const NAME_PATTERN = /^[\p{L}\p{M}' -]+$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldErrors {
  firstName?: string;
  lastName?: string;
  email?: string;
}

export default function WelcomeLogin({ onAuthenticated }: WelcomeLoginProps) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [submittingMode, setSubmittingMode] = useState<'email' | 'guest' | null>(null);

  const validateFields = (): FieldErrors => {
    const errors: FieldErrors = {};
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanEmail = email.trim();

    if (!cleanFirst) {
      errors.firstName = 'Please enter your first name.';
    } else if (cleanFirst.length > 60 || !NAME_PATTERN.test(cleanFirst)) {
      errors.firstName = 'First name contains unsupported characters.';
    }

    if (!cleanLast) {
      errors.lastName = 'Please enter your last name.';
    } else if (cleanLast.length > 60 || !NAME_PATTERN.test(cleanLast)) {
      errors.lastName = 'Last name contains unsupported characters.';
    }

    if (!cleanEmail) {
      errors.email = 'Please enter your email address.';
    } else if (cleanEmail.length > 254 || !EMAIL_PATTERN.test(cleanEmail)) {
      errors.email = 'Please enter a valid email address.';
    }

    return errors;
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingMode) return;

    setFormNotice(null);
    const errors = validateFields();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setSubmittingMode('email');
    try {
      const response = await fetch('/api/auth/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim(),
        }),
      });

      const data = (await response.json()) as AuthSessionState & { error?: string };
      if (!response.ok || !data.authenticated) {
        throw new Error(
          data.error || 'Unable to sign in right now. Please check your details and try again.'
        );
      }

      onAuthenticated(data);
    } catch (err) {
      setFormNotice(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to sign in right now. Please try again in a moment.'
      );
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleGoogleContinue = () => {
    setFormNotice(
      'Google sign-in is unavailable because Firebase Authentication setup was declined. You can continue with Email or enter as Guest below.'
    );
  };

  const handleGuestEntry = async () => {
    if (submittingMode) return;
    setFormNotice(null);
    setFieldErrors({});
    setSubmittingMode('guest');

    try {
      const response = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      const data = (await response.json()) as AuthSessionState & { error?: string };
      if (!response.ok || !data.authenticated) {
        throw new Error(data.error || 'Unable to enter as guest right now. Please try again.');
      }
      onAuthenticated(data);
    } catch (err) {
      setFormNotice(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to enter as guest right now. Please try again.'
      );
    } finally {
      setSubmittingMode(null);
    }
  };

  return (
    <div className="relative z-10 flex min-h-screen flex-col justify-between px-6 py-8 sm:px-8 sm:py-10">
      <header className="mx-auto w-full max-w-6xl">
        <p className="text-xs font-semibold tracking-[0.18em] uppercase text-[#F3EEE5]">
          THE QUOTE ARCHIVE
        </p>
      </header>

      <main className="mx-auto my-8 flex w-full max-w-[460px] items-center justify-center">
        <section
          aria-labelledby="welcome-heading"
          className="w-full rounded-[4px] border border-[#080A10]/15 bg-[#F3EEE5] px-7 py-9 text-[#080A10] shadow-[0_24px_64px_rgba(0,0,0,0.6)] sm:px-10 sm:py-11"
        >
          <p className="font-mono-label text-[11px] tracking-[0.18em] uppercase text-[#080A10]/65">
            THE QUOTE ARCHIVE
          </p>

          <h1
            id="welcome-heading"
            className="font-editorial headline-balance mt-3 text-[1.9rem] leading-[1.2] font-medium tracking-[-0.015em] text-[#080A10] sm:text-[2.15rem]"
          >
            A little space for meaningful words.
          </h1>

          <p className="mt-3 text-sm leading-[1.65] text-[#080A10]/75">
            Discover quotes, collect thoughts, and keep the words that stay with you.
          </p>

          {formNotice && (
            <div
              role="alert"
              className="mt-6 border border-[#315CCB]/35 bg-[#315CCB]/8 px-4 py-3 text-xs leading-relaxed text-[#080A10]"
            >
              {formNotice}
            </div>
          )}

          <form onSubmit={(e) => void handleEmailSubmit(e)} noValidate className="mt-7 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="first-name"
                  className="block text-[11px] font-semibold tracking-[0.08em] uppercase text-[#080A10]/80"
                >
                  First Name
                </label>
                <input
                  id="first-name"
                  name="firstName"
                  type="text"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value);
                    if (fieldErrors.firstName) {
                      setFieldErrors((prev) => ({ ...prev, firstName: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.firstName)}
                  aria-describedby={fieldErrors.firstName ? 'first-name-error' : undefined}
                  placeholder="Clara"
                  className="mt-1.5 block w-full rounded-[3px] border border-[#080A10]/22 bg-[#FAF7F1] px-3.5 py-2.5 text-sm text-[#080A10] placeholder:text-[#080A10]/40 focus:border-[#315CCB] focus:outline-none focus:ring-1 focus:ring-[#315CCB]"
                />
                {fieldErrors.firstName && (
                  <p id="first-name-error" className="mt-1.5 text-xs text-[#9E2A2B]">
                    {fieldErrors.firstName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="last-name"
                  className="block text-[11px] font-semibold tracking-[0.08em] uppercase text-[#080A10]/80"
                >
                  Last Name
                </label>
                <input
                  id="last-name"
                  name="lastName"
                  type="text"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => {
                    setLastName(e.target.value);
                    if (fieldErrors.lastName) {
                      setFieldErrors((prev) => ({ ...prev, lastName: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.lastName)}
                  aria-describedby={fieldErrors.lastName ? 'last-name-error' : undefined}
                  placeholder="Vance"
                  className="mt-1.5 block w-full rounded-[3px] border border-[#080A10]/22 bg-[#FAF7F1] px-3.5 py-2.5 text-sm text-[#080A10] placeholder:text-[#080A10]/40 focus:border-[#315CCB] focus:outline-none focus:ring-1 focus:ring-[#315CCB]"
                />
                {fieldErrors.lastName && (
                  <p id="last-name-error" className="mt-1.5 text-xs text-[#9E2A2B]">
                    {fieldErrors.lastName}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="email-address"
                className="block text-[11px] font-semibold tracking-[0.08em] uppercase text-[#080A10]/80"
              >
                Email Address
              </label>
              <input
                id="email-address"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'email-error' : undefined}
                placeholder="clara@example.com"
                className="mt-1.5 block w-full rounded-[3px] border border-[#080A10]/22 bg-[#FAF7F1] px-3.5 py-2.5 text-sm text-[#080A10] placeholder:text-[#080A10]/40 focus:border-[#315CCB] focus:outline-none focus:ring-1 focus:ring-[#315CCB]"
              />
              {fieldErrors.email && (
                <p id="email-error" className="mt-1.5 text-xs text-[#9E2A2B]">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submittingMode !== null}
              className="mt-2 inline-flex min-h-[46px] w-full items-center justify-center rounded-[3px] bg-[#315CCB] px-5 py-3 text-xs font-semibold tracking-[0.1em] uppercase text-[#F3EEE5] transition-colors duration-150 hover:bg-[#274bb0] disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315CCB] cursor-pointer"
            >
              {submittingMode === 'email' ? 'Entering Archive...' : 'Continue with Email'}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-[#080A10]/15" />
            <span className="font-mono-label text-[11px] tracking-[0.16em] text-[#080A10]/55">
              OR
            </span>
            <span className="h-px flex-1 bg-[#080A10]/15" />
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleContinue}
              disabled={submittingMode !== null}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-[3px] border border-[#080A10]/24 bg-[#FAF7F1] px-5 py-2.5 text-xs font-semibold tracking-[0.06em] text-[#080A10] transition-colors duration-150 hover:border-[#315CCB] hover:bg-white disabled:cursor-not-allowed disabled:opacity-65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315CCB] cursor-pointer"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.87-3a7.17 7.17 0 0 1-10.68-3.77H1.39v3.09A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.39 14.32A7.21 7.21 0 0 1 5 12c0-.81.14-1.59.39-2.32V6.59H1.39a12 12 0 0 0 0 10.82l4-3.09Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.39 6.59l4 3.09A7.17 7.17 0 0 1 12 4.75Z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => void handleGuestEntry()}
                disabled={submittingMode !== null}
                className="inline-flex min-h-[40px] items-center justify-center px-3 text-xs font-medium tracking-[0.06em] text-[#315CCB] underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315CCB] cursor-pointer"
              >
                {submittingMode === 'guest' ? 'Entering as Guest...' : 'Enter as Guest'}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 text-[11px] text-[#F3EEE5]/65">
        <span>THE QUOTE ARCHIVE</span>
        <div className="flex items-center gap-4">
          <a
            href="/api/export/quote-archive.zip"
            download="quote-archive.zip"
            className="text-[#F3EEE5]/80 underline-offset-4 hover:text-[#F3EEE5] hover:underline"
          >
            Download Project ZIP
          </a>
          <span className="font-mono-label">Words That Inspire. Ideas That Last.</span>
        </div>
      </footer>
    </div>
  );
}
