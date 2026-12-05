import { useState } from 'preact/hooks';
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';

function friendly(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
    return 'Email or password is incorrect.';
  if (code.includes('too-many-requests')) return 'Too many attempts. Wait a minute and try again.';
  if (code.includes('network')) return 'No connection. Sign-in needs internet the first time.';
  if (code.includes('invalid-email')) return 'That email address looks wrong.';
  return e instanceof Error ? e.message : String(e);
}

export function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setMsg({ text: friendly(err), error: true });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!email.trim()) {
      setMsg({ text: 'Enter your email above first.', error: true });
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMsg({ text: 'Password reset email sent (if that account exists).', error: false });
    } catch (err) {
      setMsg({ text: friendly(err), error: true });
    }
  };

  return (
    <div class="auth">
      <form class="auth-card" onSubmit={submit}>
        <img src="/favicon.svg" alt="" class="auth-logo" />
        <h1>Strabido</h1>
        <input
          type="email"
          autocomplete="username"
          placeholder="Email"
          value={email}
          onInput={(e) => setEmail(e.currentTarget.value)}
          required
        />
        <input
          type="password"
          autocomplete="current-password"
          placeholder="Password"
          value={password}
          onInput={(e) => setPassword(e.currentTarget.value)}
          required
        />
        <button class="primary" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" class="link" onClick={reset}>
          Forgot password?
        </button>
        {msg && <p class={msg.error ? 'msg error' : 'msg'}>{msg.text}</p>}
      </form>
    </div>
  );
}

export function VerifyEmail({ user, onVerified }: { user: User; onVerified: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    try {
      await sendEmailVerification(user);
      setMsg(`Sent. Open the link in the email to ${user.email}, then come back and tap Continue.`);
    } catch (err) {
      setMsg(friendly(err));
    }
  };

  const check = async () => {
    setBusy(true);
    try {
      await user.reload();
      if (user.emailVerified) {
        await user.getIdToken(true); // refresh so the server sees the verified claim
        onVerified();
      } else {
        setMsg("Not verified yet. Open the link in the email first (it's fine if it opens in Safari).");
      }
    } catch (err) {
      setMsg(friendly(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="auth">
      <div class="auth-card">
        <h1>Verify your email</h1>
        <p>
          One-time step: confirm that <b>{user.email}</b> is yours.
        </p>
        <button class="primary" onClick={send}>
          Send verification email
        </button>
        <button onClick={check} disabled={busy}>
          {busy ? 'Checking…' : "I've verified, continue"}
        </button>
        <button class="link" onClick={() => signOut(auth)}>
          Sign out
        </button>
        {msg && <p class="msg">{msg}</p>}
      </div>
    </div>
  );
}
