import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  ShieldCheck,
} from 'lucide-react';
import { errorMessage } from '../api';
import { OnboardArt } from '../components/Art';
import { BrandMark } from '../components/Brand';
import { useAuth } from '../context/AuthContext';
import type { Language } from '../types';

type Step = 'slides' | 'language' | 'auth';

const SLIDES = [
  {
    kicker: 'Speak',
    title: 'Spend it. Say it.',
    body: 'Say an expense in English, Telugu, Hindi or a mix. SpendSay writes it down for you.',
    cta: 'Next',
  },
  {
    kicker: 'Confirm',
    title: 'You stay in control.',
    body: 'We show what we heard. Fix the amount or category. Nothing is saved until you tap Save.',
    cta: 'Next',
  },
  {
    kicker: 'Catch missed',
    title: 'Never forget a debit.',
    body: 'Upload a bank statement. SpendSay finds payments you forgot to note, and leaves the rest alone.',
    cta: 'Choose my language',
  },
] as const;

const LANGUAGES: { code: Language; native: string; english: string; sample: string }[] = [
  { code: 'en', native: 'English', english: 'English', sample: '“I spent 120 on auto”' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu', sample: '“నేను ఆటోకి 120 ఖర్చు చేశాను”' },
  { code: 'hi', native: 'हिंदी', english: 'Hindi', sample: '“मैंने ऑटो पर 120 खर्च किए”' },
];

export default function Onboarding() {
  const navigate = useNavigate();
  const { login, signup } = useAuth();

  const [step, setStep] = useState<Step>('slides');
  const [slide, setSlide] = useState(0);
  const [language, setLanguage] = useState<Language>('en');
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const goToLanguage = () => setStep('language');
  const goToAuth = (mode: 'signup' | 'login') => {
    setAuthMode(mode);
    setError(null);
    setStep('auth');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (authMode === 'signup' && name.trim().length < 2) {
      setError('Please enter your name (at least 2 letters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (authMode === 'signup') {
        await signup({ name: name.trim(), email: email.trim(), password, language });
      } else {
        await login(email.trim(), password);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const current = SLIDES[slide];

  return (
    <div className="app-frame welcome-frame">
      <div className="welcome-inner">
        <header className="welcome-top">
          <BrandMark />
          {step === 'slides' ? (
            <button type="button" className="text-link" onClick={goToLanguage}>
              Skip
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn"
              aria-label="Go back"
              onClick={() => (step === 'auth' ? setStep('language') : setStep('slides'))}
            >
              <ArrowLeft size={20} />
            </button>
          )}
        </header>

        {step === 'slides' && (
          <div className="onboard-slide" key={slide}>
            <div className="onboard-art">
              <OnboardArt slide={slide as 0 | 1 | 2} />
            </div>
            <div className="onboard-copy">
              <span className="step-kicker">
                <span>{String(slide + 1).padStart(2, '0')}</span> {current.kicker}
              </span>
              <h1>{current.title}</h1>
              <p>{current.body}</p>
            </div>
            <div className="onboard-bottom">
              <div className="dots" role="tablist" aria-label="Onboarding slides">
                {SLIDES.map((s, i) => (
                  <button
                    key={s.kicker}
                    type="button"
                    role="tab"
                    aria-selected={i === slide}
                    aria-label={`Slide ${i + 1}: ${s.kicker}`}
                    className={`dot ${i === slide ? 'is-active' : ''}`}
                    onClick={() => setSlide(i)}
                  />
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-xl btn-full"
                onClick={() => (slide < SLIDES.length - 1 ? setSlide(slide + 1) : goToLanguage())}
              >
                {current.cta}
                <ArrowRight size={20} aria-hidden />
              </button>
              <button type="button" className="text-link center-link" onClick={() => goToAuth('login')}>
                I already have an account
              </button>
            </div>
          </div>
        )}

        {step === 'language' && (
          <div className="onboard-panel" key="language">
            <div className="panel-heading">
              <span className="step-kicker">
                <span>01</span> Your voice
              </span>
              <h1>Which language will you speak?</h1>
              <p>SpendSay understands all three, even mixed sentences. Pick the one you use most for quick follow-up questions.</p>
            </div>
            <div className="lang-list" role="radiogroup" aria-label="Speaking language">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={language === l.code}
                  className={`lang-card ${language === l.code ? 'is-selected' : ''}`}
                  onClick={() => setLanguage(l.code)}
                >
                  <span className="lang-initial" aria-hidden>
                    {l.code === 'en' ? 'A' : l.code === 'te' ? 'అ' : 'अ'}
                  </span>
                  <span className="lang-text">
                    <strong>
                      {l.native} <em>{l.code !== 'en' ? l.english : ''}</em>
                    </strong>
                    <small>{l.sample}</small>
                  </span>
                  <span className="lang-check" aria-hidden>
                    {language === l.code && <Check size={16} strokeWidth={3} />}
                  </span>
                </button>
              ))}
            </div>
            <div className="onboard-bottom">
              <button type="button" className="btn btn-primary btn-xl btn-full" onClick={() => goToAuth('signup')}>
                Continue
                <ArrowRight size={20} aria-hidden />
              </button>
              <button type="button" className="text-link center-link" onClick={() => goToAuth('login')}>
                I already have an account
              </button>
            </div>
          </div>
        )}

        {step === 'auth' && (
          <div className="onboard-panel" key="auth">
            <div className="panel-heading">
              <span className="step-kicker">
                <span>02</span> Your diary
              </span>
              <h1>{authMode === 'signup' ? 'Start your money diary.' : 'Welcome back.'}</h1>
              <p>
                {authMode === 'signup'
                  ? 'One account keeps your entries and bank matches private to you.'
                  : 'Log in to pick up where your diary left off.'}
              </p>
            </div>

            <div className="segmented auth-switch" role="tablist" aria-label="Sign up or log in">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'signup'}
                className={authMode === 'signup' ? 'is-active' : ''}
                onClick={() => {
                  setAuthMode('signup');
                  setError(null);
                }}
              >
                Sign up
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                className={authMode === 'login' ? 'is-active' : ''}
                onClick={() => {
                  setAuthMode('login');
                  setError(null);
                }}
              >
                Log in
              </button>
            </div>

            <form className="auth-form" onSubmit={submit} noValidate>
              {authMode === 'signup' && (
                <label className="field">
                  <span className="field-label">Your name</span>
                  <input
                    className="input"
                    type="text"
                    name="name"
                    autoComplete="name"
                    placeholder="e.g. Asha Rao"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                  />
                </label>
              )}
              <label className="field">
                <span className="field-label">Email</span>
                <input
                  className="input"
                  type="email"
                  name="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={254}
                />
              </label>
              <label className="field">
                <span className="field-label">Password</span>
                <span className="input-wrap">
                  <input
                    className="input input-password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={authMode === 'signup' ? 'At least 8 characters' : 'Your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    maxLength={128}
                  />
                  <button
                    type="button"
                    className="input-eye"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </span>
              </label>

              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="btn btn-primary btn-xl btn-full" disabled={submitting}>
                {submitting && <LoaderCircle size={19} className="spin" aria-hidden />}
                {authMode === 'signup' ? 'Create my diary' : 'Log in'}
                {!submitting && <ArrowRight size={20} aria-hidden />}
              </button>
            </form>

            <p className="privacy-mini">
              <ShieldCheck size={15} aria-hidden /> No spam. No raw voice saved. Delete your data anytime.
            </p>
            <button
              type="button"
              className="text-link center-link"
              onClick={() => {
                setAuthMode(authMode === 'signup' ? 'login' : 'signup');
                setError(null);
              }}
            >
              {authMode === 'signup' ? 'Already have an account? Log in' : 'New to SpendSay? Create an account'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
