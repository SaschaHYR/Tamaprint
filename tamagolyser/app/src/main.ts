import './style.css';
import { SprintRayApp, SprintRayAppError, type PrintResult, type SessionContext, type SessionFile } from '@sprintray/apps-sdk';
import { parseStl } from './stl/parser.js';
import { analyzeMesh, type MeshAnalysis } from './stl/analyze.js';
import { initViewer } from './viewer/viewer.js';
import { setState as setMascot, greet, startScan, eatFile, refuseFile, askType, evolve as mascotEvolve } from './mascot/mascot.js';
import { t, toggleLang, getLang } from './i18n/index.js';

// ── DOM helpers ─────────────────────────────────────────────────────────────
const $  = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const btn = (id: string) => $<HTMLButtonElement>(id);
const show = (...ids: string[]) => ids.forEach(id => $(id).classList.remove('hidden'));
const hide = (...ids: string[]) => ids.forEach(id => $(id).classList.add('hidden'));
function status(text: string, tone: 'muted' | 'ok' | 'bad' | 'warn' = 'muted') {
  const el = $('status');
  el.textContent = text;
  el.className = tone;
}
const errorCode = (e: unknown) => (e instanceof SprintRayAppError ? e.code : undefined);
const sessionEnded = (e: unknown) => errorCode(e) === 'session_ended';
const appError = (what: string, e: unknown) =>
  sessionEnded(e) ? t('status.session_ended') : t('status.error', { msg: e instanceof Error ? e.message : String(e) });

// ── App state ────────────────────────────────────────────────────────────────
let app: SprintRayApp;
let session: SessionContext | undefined;
let selectedFile: SessionFile | null = null;
let meshAnalysis: MeshAnalysis | null = null;
let resultFileId: string | null = null;
let paid = false;
let isFree: boolean | null = null;
let disposeViewer: (() => void) | null = null;
let currentTokens = 0;

const EVOLUTION_LEVELS = [
  { min: 0,  key: 'token.level.1' },
  { min: 5,  key: 'token.level.2' },
  { min: 15, key: 'token.level.3' },
  { min: 30, key: 'token.level.4' },
  { min: 60, key: 'token.level.5' },
];

function evolutionLevel(tokens: number): number {
  let level = 1;
  for (let i = 0; i < EVOLUTION_LEVELS.length; i++) {
    if (tokens >= EVOLUTION_LEVELS[i].min) level = i + 1;
  }
  return level;
}

function evolutionName(level: number): string {
  return t(EVOLUTION_LEVELS[Math.min(level, EVOLUTION_LEVELS.length) - 1].key);
}

// ── i18n ─────────────────────────────────────────────────────────────────────
function applyI18n() {
  $('app-title').textContent = t('header.title');
  btn('lang-toggle').textContent = t('lang.toggle');
  btn('run').textContent = t('run.btn');
  btn('print').textContent = t('print.btn');
  $('lbl-files').textContent = t('files.title');
  $('lbl-cost').textContent = t('cost.title');
  $('lbl-density').textContent = t('cost.density');
  $('lbl-price').textContent = t('cost.price');
  $('lbl-type').textContent = t('type.label');
  $('lbl-doubt').textContent = t('doubt.label');
  document.documentElement.lang = getLang();
}

btn('lang-toggle').addEventListener('click', () => {
  toggleLang();
  applyI18n();
});

// ── Cost calculator ──────────────────────────────────────────────────────────
function updateCost() {
  if (!meshAnalysis) return;
  const volumeCm3 = meshAnalysis.volumeMm3 / 1000;
  const density = parseFloat($<HTMLInputElement>('density').value) || 1.1;
  const pricePerGram = parseFloat($<HTMLInputElement>('price-per-gram').value) || 0.80;
  const cost = volumeCm3 * density * pricePerGram;
  $('cost-result').textContent = t('cost.result', { c: cost.toFixed(2) });
}
$('density').addEventListener('input', updateCost);
$('price-per-gram').addEventListener('input', updateCost);

// ── Token display ────────────────────────────────────────────────────────────
function showTokens(tokens: number) {
  currentTokens = tokens;
  const level = evolutionLevel(tokens);
  $('tokens-display').innerHTML = `
    <span class="token-count">${tokens}</span>
    <div class="token-info">
      <span class="level-label">${t('token.level', { l: level })}</span>
      <span class="level-name">${evolutionName(level)}</span>
    </div>
  `;
  show('tokens-card');
}

// ── Main connect ─────────────────────────────────────────────────────────────
async function main() {
  applyI18n();
  status(t('status.connecting'));

  try {
    app = await SprintRayApp.connect();
  } catch (e) {
    status(appError('connect', e), 'bad');
    return;
  }

  app.autoResize();
  app.onSignInRequired(() => askToSignIn(t('signin.expired')));
  app.onCheckoutResult(onCheckoutResult);

  try {
    await loadSession();
    greet(t);
  } catch (e) {
    if (errorCode(e) === 'sign_in_required') askToSignIn();
    else status(appError('session', e), 'bad');
  }
}

// ── Sign-in ───────────────────────────────────────────────────────────────────
function askToSignIn(why = t('signin.why')) {
  $('signin-why').textContent = why;
  show('signin-card');
  status('');
}

btn('signin').addEventListener('click', async () => {
  btn('signin').disabled = true;
  try {
    await app.signIn();
    hide('signin-card');
    if (app.missingScopes.length) app.toast('warning', `Missing scopes: ${app.missingScopes.join(', ')}`);
    if (session) status('', 'ok');
    else await loadSession();
  } catch (e) {
    const c = errorCode(e);
    askToSignIn(
      c === 'popup_blocked'    ? t('signin.popup_blocked') :
      c === 'sign_in_cancelled'? t('signin.cancelled') :
      appError('sign-in', e)
    );
  } finally {
    btn('signin').disabled = false;
  }
});

// ── Load session ──────────────────────────────────────────────────────────────
async function loadSession() {
  session = await app.getSession();
  const files = session.files.filter(f => f.name.toLowerCase().endsWith('.stl') || f.type === 'stl' || f.type === '.stl');

  $('lbl-files').textContent = t('files.title');
  const list = $('files');
  list.innerHTML = '';

  if (!files.length) {
    const li = document.createElement('li');
    li.textContent = t('files.none');
    li.style.color = 'var(--bad)';
    list.append(li);
    show('files-card');
    return;
  }

  for (const f of files) {
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'stlfile'; radio.value = f.id;
    radio.addEventListener('change', () => selectFile(f));
    const label = document.createElement('label');
    label.append(radio, ` ${f.name} (${f.size.toLocaleString()} ${t('files.bytes')})`);
    const li = document.createElement('li');
    li.append(label);
    list.append(li);
  }

  if (files.length === 1) {
    (list.querySelector('input') as HTMLInputElement).checked = true;
    selectFile(files[0]);
  }

  show('files-card', 'analyse-card');

  if (session.completion?.paid) {
    paid = true;
    status('', 'ok');
  }
}

function selectFile(f: SessionFile) {
  selectedFile = f;
  btn('run').disabled = false;
}

// ── Analyse ───────────────────────────────────────────────────────────────────
btn('run').addEventListener('click', async () => {
  if (!selectedFile) return;
  btn('run').disabled = true;

  try {
    startScan(t);
    status(t('mascot.scanning'));

    const bytes = new Uint8Array(await (await app.downloadFile(selectedFile.id)).arrayBuffer());

    const parsed = parseStl(bytes.buffer);
    meshAnalysis = analyzeMesh(parsed);

    // Show viewer
    if (disposeViewer) disposeViewer();
    show('viewer-card');
    const canvas = $<HTMLCanvasElement>('viewer-canvas');
    disposeViewer = initViewer(canvas, parsed, meshAnalysis);

    // Mesh stats
    const { triangleCount, dimensions, volumeMm3, isolatedFragments, edges } = meshAnalysis;
    $('mesh-stats').innerHTML = [
      `<span class="stat-label">Triangles</span><span class="stat-value">${triangleCount.toLocaleString()}</span>`,
      `<span class="stat-label">Dimensions (mm)</span><span class="stat-value">${dimensions.map(d => d.toFixed(1)).join(' × ')}</span>`,
      `<span class="stat-label">Volume</span><span class="stat-value">${volumeMm3.toFixed(0)} mm³</span>`,
      `<span class="stat-label">Fragments</span><span class="stat-value">${isolatedFragments}</span>`,
      `<span class="stat-label">Open edges</span><span class="stat-value" style="color:${edges.openEdgeCount > 0 ? 'var(--bad)' : 'var(--ok)'}">${edges.openEdgeCount}</span>`,
      `<span class="stat-label">Non-manifold</span><span class="stat-value" style="color:${edges.nonManifoldEdgeCount > 0 ? 'var(--bad)' : 'var(--ok)'}">${edges.nonManifoldEdgeCount}</span>`,
    ].join('');

    showVerdict(meshAnalysis);

  } catch (e) {
    status(appError('analyse', e), 'bad');
    btn('run').disabled = sessionEnded(e);
    setMascot('idle');
  }
});

// ── Verdict ───────────────────────────────────────────────────────────────────
function showVerdict(analysis: MeshAnalysis) {
  hide('doubt-wrap');
  show('verdict-card', 'type-wrap');

  const vm = $('verdict-msg');
  const { verdict, triangleCount, isolatedFragments, edges } = analysis;

  if (verdict === 'healthy') {
    vm.className = 'ok';
    vm.textContent = t('verdict.healthy', { tris: triangleCount.toLocaleString(), frags: isolatedFragments });
    eatFile(t);
    show('cost-card');
    updateCost();
    btn('complete').disabled = true;
    btn('complete').textContent = isFree ? t('complete.btn.free') : t('complete.btn.paid');
    show('complete-card');

  } else if (verdict === 'open') {
    vm.className = 'bad';
    vm.textContent = t('verdict.open', { open: edges.openEdgeCount });
    refuseFile(t);
    hide('cost-card', 'complete-card', 'type-wrap');

  } else {
    vm.className = 'warn';
    vm.textContent = t('verdict.ambiguous', { open: edges.openEdgeCount });
    askType(t);
    hide('type-wrap');
    show('doubt-wrap');
  }

  status('');
}

// Doubt resolution buttons
document.querySelectorAll<HTMLButtonElement>('[data-answer]').forEach(el => {
  el.addEventListener('click', () => {
    const answer = el.dataset['answer'];
    hide('doubt-wrap');
    if (answer === 'scan') {
      $('verdict-msg').textContent = t('doubt.scan_msg');
      $('verdict-msg').className = 'bad';
      refuseFile(t);
      hide('cost-card', 'complete-card', 'type-wrap');
    } else {
      eatFile(t);
      show('type-wrap', 'cost-card', 'complete-card');
      updateCost();
      btn('complete').disabled = true;
      btn('complete').textContent = isFree ? t('complete.btn.free') : t('complete.btn.paid');
    }
  });
});

// ── Complete ──────────────────────────────────────────────────────────────────
btn('complete').addEventListener('click', async () => {
  btn('complete').disabled = true;

  try {
    // Upload a copy of the original file as the deliverable
    if (!selectedFile || !meshAnalysis) return;
    const bytes = await (await app.downloadFile(selectedFile.id)).arrayBuffer();
    const applianceType = $<HTMLSelectElement>('appliance-type').value;
    const baseName = selectedFile.name.replace(/\.[^.]+$/, '');

    status('Uploading result…');
    const result = await app.uploadFile(
      new Blob([bytes], { type: 'model/stl' }),
      `${baseName}-tamagolyser.stl`,
      { applianceType: applianceType as Parameters<typeof app.uploadFile>[2] extends { applianceType?: infer A } ? A : never }
    );
    resultFileId = result.id;
    isFree = result.isLocked === false;

    btn('complete').textContent = isFree ? t('complete.btn.free') : t('complete.btn.paid');

    status(isFree ? t('complete.done.free') : t('complete.done.paid'));
    await app.complete([result.id], isFree ? undefined : { openCheckout: true });

  } catch (e) {
    status(appError('complete', e), 'bad');
    btn('complete').disabled = sessionEnded(e);
  }
});

// ── Checkout result ───────────────────────────────────────────────────────────
function onCheckoutResult(r: { status: 'paid' | 'cancelled' }) {
  if (r.status === 'cancelled') {
    status(t('complete.cancelled'), 'bad');
    btn('complete').disabled = false;
    return;
  }
  paid = true;
  status('', 'ok');
  if (resultFileId) {
    show('print-card');
    btn('print').disabled = false;
  }
}

// ── Print ─────────────────────────────────────────────────────────────────────
const PRINT_ERRORS: Record<string, string> = {
  output_locked: 'print.error.output_locked',
  output_not_in_session: 'print.error.output_not_in_session',
  print_not_allowed: 'print.error.print_not_allowed',
  session_ended: 'print.error.session_ended',
  timeout: 'print.error.timeout',
  print_failed: 'print.error.print_failed',
};

function printLine(r: PrintResult): [string, string] {
  if (r.status === 'queued') return [t('print.queued', { ref: r.printJobRef ?? '?' }), 'ok'];
  if (r.status === 'cancelled') return [t('print.cancelled'), 'muted'];
  const c = r.error?.code ?? 'print_failed';
  return [`${t('print.error.print_failed')} (${t(PRINT_ERRORS[c] ?? 'print.error.print_failed')})`, 'bad'];
}

btn('print').addEventListener('click', async () => {
  if (!resultFileId) return;
  btn('print').disabled = true;
  const lineEl = $('print-result');
  lineEl.textContent = t('print.waiting');
  lineEl.className = 'muted';

  try {
    const r = await app.requestPrint(resultFileId);
    const [text, tone] = printLine(r);
    lineEl.textContent = text;
    lineEl.className = tone;
    btn('print').disabled = sessionEnded(r.error?.code === 'session_ended' ? new SprintRayAppError('session_ended', '') : false as never);

    if (r.status === 'queued') {
      await awardToken(selectedFile);
    }
  } catch (e) {
    lineEl.textContent = appError('print', e);
    lineEl.className = 'bad';
    btn('print').disabled = sessionEnded(e);
  }
});

// ── Token award (graceful-fail — server optional) ─────────────────────────────
async function awardToken(file: SessionFile | null) {
  if (!file) return;
  try {
    const bytes = await (await app.downloadFile(file.id)).arrayBuffer();
    const hash = await sha256hex(bytes);
    const previousLevel = evolutionLevel(currentTokens);
    const newTokens = currentTokens + 1;
    showTokens(newTokens);
    const newLevel = evolutionLevel(newTokens);
    if (newLevel > previousLevel) {
      mascotEvolve(newLevel, t);
    }
  } catch {
    // Server unavailable — skip silently
  }
}

async function sha256hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ── Boot ──────────────────────────────────────────────────────────────────────
main();
