(function () {
  const quoteTextEl = document.getElementById('quote-text');
  const quoteAuthorEl = document.getElementById('quote-author');
  const quoteMetaEl = document.getElementById('quote-meta');
  const duplicateNoteEl = document.getElementById('duplicate-note');
  const quoteErrorEl = document.getElementById('quote-error');
  const quoteErrorTextEl = document.getElementById('quote-error-text');
  const generateBtn = document.getElementById('generate-btn');
  const copyBtn = document.getElementById('copy-btn');
  const heroGenerateBtn = document.getElementById('hero-generate-btn');
  const headerGenerateBtn = document.getElementById('header-generate-btn');
  const historyListEl = document.getElementById('history-list');
  const historyCountEl = document.getElementById('history-count');
  const historyErrorEl = document.getElementById('history-error');
  const mobileToggleBtn = document.getElementById('mobile-menu-toggle');
  const mobileNavEl = document.getElementById('mobile-nav');
  const welcomeScreenEl = document.getElementById('welcome-screen');
  const archiveAppEl = document.getElementById('archive-app');
  const emailLoginForm = document.getElementById('email-login-form');
  const firstNameInput = document.getElementById('first-name');
  const lastNameInput = document.getElementById('last-name');
  const emailInput = document.getElementById('email-address');
  const firstNameErrorEl = document.getElementById('first-name-error');
  const lastNameErrorEl = document.getElementById('last-name-error');
  const emailErrorEl = document.getElementById('email-error');
  const loginNoticeEl = document.getElementById('login-notice');
  const googleLoginBtn = document.getElementById('google-login-btn');
  const guestLoginBtn = document.getElementById('guest-login-btn');
  const signOutBtn = document.getElementById('sign-out-btn');
  const mobileSignOutBtn = document.getElementById('mobile-sign-out-btn');
  const readerLabelEl = document.getElementById('session-reader-label');

  let currentQuote = null;
  let isFetching = false;

  function formatTimestamp(isoString) {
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

  function renderActiveQuote(entry, isDuplicate) {
    currentQuote = entry;
    quoteTextEl.textContent = entry.quote;
    quoteAuthorEl.textContent = '— ' + entry.author;
    quoteMetaEl.textContent =
      'Entry #' + String(entry.id).padStart(2, '0') + ' · ' + formatTimestamp(entry.fetched_at);
    duplicateNoteEl.hidden = !isDuplicate;
    copyBtn.hidden = false;
  }

  function showQuoteError(message) {
    quoteErrorTextEl.textContent = message;
    quoteErrorEl.hidden = false;
  }

  function clearQuoteError() {
    quoteErrorEl.hidden = true;
    quoteErrorTextEl.textContent = '';
  }

  function renderHistory(quotes) {
    historyListEl.textContent = '';
    const items = Array.isArray(quotes) ? quotes.slice(0, 10) : [];
    historyCountEl.textContent = 'Latest ' + items.length + ' of 10 max · Newest first';

    if (items.length === 0) {
      const emptyItem = document.createElement('li');
      emptyItem.className = 'history-item';
      const emptyMessage = document.createElement('p');
      emptyMessage.className = 'history-meta';
      emptyMessage.style.padding = '2rem 1.25rem';
      emptyMessage.textContent =
        'No quotes have been archived yet. Generate a quote above to record your first entry.';
      emptyItem.appendChild(emptyMessage);
      historyListEl.appendChild(emptyItem);
      return;
    }

    items.forEach(function (item, index) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item-btn';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'history-index';
      idxSpan.textContent = String(index + 1).padStart(2, '0');

      const bodyDiv = document.createElement('div');
      const pQuote = document.createElement('p');
      pQuote.className = 'history-quote';
      pQuote.textContent = '“' + item.quote + '”';

      const pMeta = document.createElement('p');
      pMeta.className = 'history-meta';
      pMeta.textContent = item.author + ' · ' + formatTimestamp(item.fetched_at);

      bodyDiv.appendChild(pQuote);
      bodyDiv.appendChild(pMeta);
      btn.appendChild(idxSpan);
      btn.appendChild(bodyDiv);

      btn.addEventListener('click', function () {
        clearQuoteError();
        renderActiveQuote(item, false);
        document.getElementById('generator').scrollIntoView({ behavior: 'smooth' });
      });

      li.appendChild(btn);
      historyListEl.appendChild(li);
    });
  }

  async function loadHistory(seedStageIfEmpty) {
    try {
      historyErrorEl.hidden = true;
      const response = await fetch('/api/history', { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load quote history right now.');
      }
      const quotes = Array.isArray(data.quotes) ? data.quotes : [];
      renderHistory(quotes);
      if (seedStageIfEmpty && quotes.length > 0 && !currentQuote) {
        renderActiveQuote(quotes[0], false);
      }
      return quotes;
    } catch (err) {
      historyErrorEl.textContent =
        err instanceof Error && err.message ? err.message : 'Unable to load quote history right now.';
      historyErrorEl.hidden = false;
      return [];
    }
  }

  async function generateNewQuote() {
    if (isFetching) {
      return;
    }
    isFetching = true;
    clearQuoteError();
    duplicateNoteEl.hidden = true;
    generateBtn.disabled = true;
    generateBtn.textContent = 'Fetching Quote...';

    try {
      const response = await fetch('/api/quote', { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok || !data.quote || !data.author) {
        throw new Error(
          data.error || 'Unable to fetch a new quote right now. Please try again in a moment.'
        );
      }
      renderActiveQuote(data, Boolean(data.duplicate));
      await loadHistory(false);
    } catch (err) {
      showQuoteError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to fetch a new quote right now. Please try again in a moment.'
      );
    } finally {
      isFetching = false;
      generateBtn.disabled = false;
      generateBtn.textContent = 'Generate New Quote';
    }
  }

  function showArchive(sessionData) {
    welcomeScreenEl.hidden = true;
    archiveAppEl.hidden = false;
    if (readerLabelEl) {
      readerLabelEl.textContent =
        sessionData && sessionData.mode === 'email' && sessionData.user
          ? sessionData.user.firstName + ' ' + sessionData.user.lastName
          : 'Guest';
    }
    loadHistory(true).then(function (quotes) {
      if (quotes.length === 0) {
        generateNewQuote();
      }
    });
  }

  function showWelcome() {
    archiveAppEl.hidden = true;
    welcomeScreenEl.hidden = false;
  }

  async function logoutUser() {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    showWelcome();
  }

  generateBtn.addEventListener('click', generateNewQuote);
  heroGenerateBtn.addEventListener('click', function () {
    document.getElementById('generator').scrollIntoView({ behavior: 'smooth' });
    generateNewQuote();
  });
  headerGenerateBtn.addEventListener('click', function () {
    document.getElementById('generator').scrollIntoView({ behavior: 'smooth' });
    generateNewQuote();
  });

  copyBtn.addEventListener('click', async function () {
    if (!currentQuote) {
      return;
    }
    try {
      await navigator.clipboard.writeText('"' + currentQuote.quote + '" — ' + currentQuote.author);
      copyBtn.textContent = 'Copied';
      window.setTimeout(function () {
        copyBtn.textContent = 'Copy Quote';
      }, 2000);
    } catch (_err) {
      copyBtn.textContent = 'Copy Quote';
    }
  });

  if (mobileToggleBtn && mobileNavEl) {
    mobileToggleBtn.addEventListener('click', function () {
      const nextHidden = !mobileNavEl.hidden;
      mobileNavEl.hidden = nextHidden;
      mobileToggleBtn.setAttribute('aria-expanded', String(!nextHidden));
    });
  }

  if (emailLoginForm) {
    emailLoginForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      loginNoticeEl.hidden = true;
      firstNameErrorEl.hidden = true;
      lastNameErrorEl.hidden = true;
      emailErrorEl.hidden = true;

      const firstName = firstNameInput.value.trim();
      const lastName = lastNameInput.value.trim();
      const email = emailInput.value.trim();
      let hasError = false;

      if (!firstName) {
        firstNameErrorEl.textContent = 'Please enter your first name.';
        firstNameErrorEl.hidden = false;
        hasError = true;
      }
      if (!lastName) {
        lastNameErrorEl.textContent = 'Please enter your last name.';
        lastNameErrorEl.hidden = false;
        hasError = true;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        emailErrorEl.textContent = 'Please enter a valid email address.';
        emailErrorEl.hidden = false;
        hasError = true;
      }
      if (hasError) {
        return;
      }

      try {
        const res = await fetch('/api/auth/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ firstName: firstName, lastName: lastName, email: email }),
        });
        const data = await res.json();
        if (!res.ok || !data.authenticated) {
          throw new Error(data.error || 'Unable to sign in right now.');
        }
        showArchive(data);
      } catch (err) {
        loginNoticeEl.textContent =
          err instanceof Error ? err.message : 'Unable to sign in right now.';
        loginNoticeEl.hidden = false;
      }
    });
  }

  if (googleLoginBtn) {
    googleLoginBtn.addEventListener('click', function () {
      loginNoticeEl.textContent =
        'Google sign-in requires Firebase Authentication configuration. You can continue with Email or enter as Guest below.';
      loginNoticeEl.hidden = false;
    });
  }

  if (guestLoginBtn) {
    guestLoginBtn.addEventListener('click', async function () {
      loginNoticeEl.hidden = true;
      try {
        const res = await fetch('/api/auth/guest', {
          method: 'POST',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        });
        const data = await res.json();
        if (!res.ok || !data.authenticated) {
          throw new Error(data.error || 'Unable to enter as guest right now.');
        }
        showArchive(data);
      } catch (err) {
        loginNoticeEl.textContent =
          err instanceof Error ? err.message : 'Unable to enter as guest right now.';
        loginNoticeEl.hidden = false;
      }
    });
  }

  if (signOutBtn) {
    signOutBtn.addEventListener('click', logoutUser);
  }
  if (mobileSignOutBtn) {
    mobileSignOutBtn.addEventListener('click', logoutUser);
  }

  fetch('/api/auth/session', { headers: { Accept: 'application/json' } })
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      if (data && data.authenticated) {
        showArchive(data);
      } else {
        showWelcome();
      }
    })
    .catch(function () {
      showWelcome();
    });
})();
