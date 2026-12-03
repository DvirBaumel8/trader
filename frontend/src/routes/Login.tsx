import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { Button } from '../components/ui/Button';
import { inputClasses } from '../components/ui/inputClasses';
import {
  forgetUser,
  getRememberedUser,
  rememberUser,
  setToken,
  type RememberedUser,
} from '../lib/auth';

const inputClass = `${inputClasses('md')} rounded-xl px-4 py-3`;

interface Session {
  accessToken: string;
  /**
   * Optional on purpose. An API older than this build — a branch preview
   * pointed at production, or a frontend deployed a few minutes ahead of the
   * API — returns only the token. Signing in must still work; the device just
   * does not learn who signed in.
   */
  user?: RememberedUser;
}

type Mode = 'SIGN_IN' | 'SIGN_UP' | 'APP_PASSWORD';

function messageFor(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message || fallback;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return (err as { message?: string }).message || fallback;
  }
  return 'אין חיבור לשרת';
}

export function Login() {
  const navigate = useNavigate();
  const remembered = getRememberedUser();

  /**
   * A returning person lands on sign-in with their email already filled.
   * The owner's own account predates accounts entirely and has no email, so
   * the shared-password form stays reachable and is the default whenever
   * nobody has been remembered on this device — taking that away would lock
   * him out of his own portfolio.
   */
  const [mode, setMode] = useState<Mode>(
    remembered?.email ? 'SIGN_IN' : 'APP_PASSWORD',
  );
  const [email, setEmail] = useState(remembered?.email ?? '');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleAvailable, setGoogleAvailable] = useState(false);

  // Google is only offered where the server says it is configured — without
  // GOOGLE_CLIENT_ID the button would be a dead end.
  useEffect(() => {
    let cancelled = false;
    api<{ google: boolean }>('/auth/config')
      .then((c) => {
        if (!cancelled) setGoogleAvailable(c.google);
      })
      .catch(() => {
        // An unreachable server is reported by the sign-in attempt itself;
        // silently leaving the button hidden is the honest default.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function accept(session: Session) {
    setToken(session.accessToken);
    if (session.user) rememberUser(session.user);
    navigate('/', { replace: true });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'APP_PASSWORD') {
        accept(
          await api<Session>('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ password }),
          }),
        );
      } else if (mode === 'SIGN_IN') {
        accept(
          await api<Session>('/auth/signin', {
            method: 'POST',
            body: JSON.stringify({ email: email.trim(), password }),
          }),
        );
      } else {
        accept(
          await api<Session>('/auth/signup', {
            method: 'POST',
            body: JSON.stringify({
              email: email.trim(),
              password,
              ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
            }),
          }),
        );
      }
    } catch (err) {
      setError(
        messageFor(
          err,
          mode === 'SIGN_UP' ? 'לא ניתן ליצור את החשבון' : 'הפרטים שגויים',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const needsEmail = mode !== 'APP_PASSWORD';

  return (
    <div className="mx-auto flex min-h-full max-w-sm flex-col justify-center px-6">
      <h1 className="mb-2 text-center text-lg font-semibold text-text">Trader</h1>

      {remembered && (
        <div className="mb-5 flex flex-col items-center gap-1">
          {remembered.avatarUrl && (
            <img
              src={remembered.avatarUrl}
              alt=""
              className="h-10 w-10 rounded-full"
            />
          )}
          <p className="text-sm text-muted">
            ברוך שובך, <span className="text-text">{remembered.displayName}</span>
          </p>
          <button
            type="button"
            onClick={() => {
              forgetUser();
              setEmail('');
              setMode('SIGN_IN');
            }}
            className="text-[11px] text-muted underline underline-offset-4"
          >
            לא אתה?
          </button>
        </div>
      )}

      <form onSubmit={submit} className="space-y-3">
        {needsEmail && (
          <input
            type="email"
            autoComplete="email"
            autoFocus={!remembered}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="אימייל"
            className={inputClass}
          />
        )}
        {mode === 'SIGN_UP' && (
          <input
            type="text"
            autoComplete="nickname"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="שם (לא חובה)"
            className={inputClass}
          />
        )}
        <input
          type="password"
          autoFocus={Boolean(remembered) || mode === 'APP_PASSWORD'}
          autoComplete={mode === 'SIGN_UP' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === 'SIGN_UP' ? 'סיסמה (8 תווים לפחות)' : 'סיסמה'}
          className={inputClass}
        />
        {error && <p className="text-sm text-down">{error}</p>}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full rounded-xl"
          disabled={
            submitting ||
            password.length === 0 ||
            (needsEmail && email.trim().length === 0)
          }
        >
          {submitting
            ? 'בודק…'
            : mode === 'SIGN_UP'
              ? 'צור חשבון'
              : 'התחבר'}
        </Button>
      </form>

      {googleAvailable && (
        <GoogleButton onSession={accept} onError={setError} />
      )}

      <div className="mt-5 flex flex-col items-center gap-2 text-xs text-muted">
        {mode === 'SIGN_UP' ? (
          <button type="button" onClick={() => setMode('SIGN_IN')} className="underline underline-offset-4">
            כבר יש לך חשבון? התחבר
          </button>
        ) : (
          <button type="button" onClick={() => setMode('SIGN_UP')} className="underline underline-offset-4">
            חדש כאן? צור חשבון
          </button>
        )}
        {mode === 'APP_PASSWORD' ? (
          <button type="button" onClick={() => setMode('SIGN_IN')} className="underline underline-offset-4">
            התחבר עם אימייל במקום
          </button>
        ) : (
          <button type="button" onClick={() => setMode('APP_PASSWORD')} className="underline underline-offset-4">
            השתמש בסיסמת האפליקציה
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Google Identity Services, loaded only where it is configured.
 *
 * The script is injected rather than put in index.html so a deployment
 * without Google sign-in never fetches it at all — and so the CSP surface of
 * the normal app is unchanged for everyone who does not use it.
 */
function GoogleButton({
  onSession,
  onError,
}: {
  onSession: (session: Session) => void;
  onError: (message: string) => void;
}) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const existing = document.getElementById('gsi-script');
    if (existing) {
      setReady(true);
      return;
    }
    const script = document.createElement('script');
    script.id = 'gsi-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => setReady(true);
    script.onerror = () => onError('לא ניתן לטעון את ההתחברות עם Google');
    document.head.appendChild(script);
  }, [onError]);

  useEffect(() => {
    if (!ready) return;
    const google = (window as unknown as { google?: GoogleAccounts }).google;
    const target = document.getElementById('google-button');
    if (!google || !target) return;

    google.accounts.id.initialize({
      client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '',
      callback: (response: { credential: string }) => {
        api<Session>('/auth/google', {
          method: 'POST',
          body: JSON.stringify({ idToken: response.credential }),
        })
          .then(onSession)
          .catch((err) => onError(messageFor(err, 'ההתחברות עם Google נכשלה')));
      },
    });
    google.accounts.id.renderButton(target, {
      theme: 'filled_black',
      size: 'large',
      width: 320,
    });
  }, [ready, onSession, onError]);

  return (
    <div className="mt-4 flex justify-center">
      <div id="google-button" />
    </div>
  );
}

interface GoogleAccounts {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string;
        callback: (response: { credential: string }) => void;
      }) => void;
      renderButton: (
        target: HTMLElement,
        options: { theme: string; size: string; width: number },
      ) => void;
    };
  };
}
